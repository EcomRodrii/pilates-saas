import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoDelPanel, panelCerrado, type FilaEstadoPanel } from './estado-panel.ts';

// Cuándo se cierra de verdad un estudio, con el cobro forzoso encendido y Stripe listo. Los valores son inventados.
const ENTORNO = {
  BILLING_ENFORCED: 'true', STRIPE_SECRET_KEY: 'clave-de-mentira', FOUNDING_GRATIS: '',
  STRIPE_PRICE_BASE: 'precio-base', STRIPE_PRICE_ESTUDIO: 'precio-estudio', STRIPE_PRICE_CADENA: 'precio-cadena',
};
const antes = Object.fromEntries(Object.keys(ENTORNO).map((k) => [k, process.env[k]]));
test.before(() => { Object.assign(process.env, ENTORNO); });
test.after(() => { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const AHORA = new Date('2026-12-25T12:00:00Z');
const GRATIS_ENCENDIDO = { FOUNDING_GRATIS: 'on' };

type Respuesta = { data: unknown; error: { message: string } | null };
/** La base: qué contesta cada tabla según sea leer o escribir. Apunta las escrituras. */
function base(contesta: (tabla: string, op: 'leer' | 'escribir') => Respuesta | undefined) {
  const escrituras: string[] = [];
  const admin = {
    from(tabla: string) {
      let op: 'leer' | 'escribir' = 'leer';
      const resuelve = () => Promise.resolve(contesta(tabla, op) ?? { data: op === 'escribir' ? [{ id: 'x' }] : [], error: null });
      const q: Record<string, unknown> = { then: (si: (r: Respuesta) => unknown, no: (e: unknown) => unknown) => resuelve().then(si, no), single: resuelve, maybeSingle: resuelve };
      for (const m of ['select', 'eq', 'neq', 'is', 'in', 'or', 'order', 'limit']) q[m] = () => q;
      for (const m of ['update', 'delete', 'upsert']) q[m] = () => { op = 'escribir'; escrituras.push(`${tabla}.${m}`); return q; };
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, escrituras };
}
const vacia = () => base(() => undefined);
const uso = (reservas: number, excedidoDesde: string | null) => base((tabla, op) => (tabla === 'uso_plan_gratis' && op === 'leer'
  ? { data: [{ studio_id: 'st-1', alumnas_activas: 1, reservas_30_dias: reservas, excedido_desde: excedidoDesde, medido_en: AHORA.toISOString(), creado_en: '2026-11-01T00:00:00Z' }], error: null }
  : undefined));

const fila = (o: Partial<FilaEstadoPanel> = {}): FilaEstadoPanel => ({
  id: 'st-1', plan: 'BASE', subscription_status: 'active', subscription_id: 'sub_1', cadena_id: null, stripe_customer_id: null,
  supresion_pedida_en: null, trial_ends_at: null, owner_auth_user_id: null, ...o,
});
/** Stripe con esas suscripciones, o que falla con ese error. */
const stripeCon = (r: (string | Record<string, unknown>)[] | Error) => ({
  subscriptions: { list: async () => { if (r instanceof Error) throw r; return { data: r.map((s, i) => ({ id: `sub_${i}`, ...(typeof s === 'string' ? { status: s } : s) })) }; } },
  checkout: { sessions: { list: async () => ({ data: [] }) } },
}) as never;
const estado = (o: Partial<FilaEstadoPanel>, { admin } = vacia(), entorno: Record<string, string> = {}, stripe: never | null = null) =>
  estadoDelPanel(admin, fila(o), AHORA, { entorno, stripe });

test('abierto: al día, con un cobro que se está reintentando y en prueba', async () => {
  assert.equal((await estado({})).sinDecidir, false);
  for (const o of [
    { subscription_status: 'active' }, { subscription_status: 'past_due' },
    { subscription_status: 'trialing', subscription_id: null, trial_ends_at: '2026-12-26T00:00:00Z' },
  ]) assert.equal((await estado(o)).bloqueado, false, JSON.stringify(o));
});

test('cerrado: prueba agotada, baja, impago definitivo y plan gratis cerrado', async () => {
  for (const o of [
    { subscription_status: 'trialing', subscription_id: null, trial_ends_at: '2026-12-25T11:59:00Z' },
    { subscription_status: 'trial_expirado', subscription_id: null }, { subscription_status: 'canceled' },
    { subscription_status: 'unpaid' }, { subscription_status: 'gratis_cerrado', subscription_id: null },
  ]) assert.equal((await estado(o)).bloqueado, true, JSON.stringify(o));
});

test('plan gratis: abierto dentro del límite, durante todo el margen y sin poder medir; cerrado al acabar', async () => {
  const gratis = { subscription_status: 'gratis', subscription_id: null };
  assert.equal((await estado(gratis, uso(10, null))).bloqueado, false);
  const enMargen = await estado(gratis, uso(900, '2026-12-24'));
  assert.equal(enMargen.gratis?.fase, 'MARGEN');
  assert.equal(enMargen.bloqueado, false);
  assert.equal((await estado(gratis, base((t) => (t === 'uso_plan_gratis' ? { data: null, error: { message: 'caída' } } : undefined)))).bloqueado, false);
  const acabado = uso(900, '2026-12-01');
  assert.equal((await estado(gratis, acabado)).bloqueado, true);
  assert.deepEqual(acabado.escrituras, ['studios.update'], 'lo deja escrito, como siempre');
});

test('un pago a medias (3DS) desde el plan gratis no cierra', async () => {
  const r = await estado({ subscription_status: 'incomplete' }, uso(10, null), GRATIS_ENCENDIDO);
  assert.equal(r.bloqueado, false);
  assert.equal(r.gratis?.fase, 'DENTRO');
});

test('un fallo de paso no cierra: Stripe o la cadena sin contestar, u otra petición que cambió la fila a la vez', async () => {
  const agotada = { subscription_status: 'trial_expirado', subscription_id: null };
  const conCliente = { ...agotada, stripe_customer_id: 'cus_1' };
  for (const fallo of [new Error('sin red'), Object.assign(new Error('demasiadas'), { statusCode: 429, code: 'rate_limit' }), Object.assign(new Error('clave'), { statusCode: 401 })]) {
    const r = await estado(conCliente, vacia(), GRATIS_ENCENDIDO, stripeCon(fallo));
    assert.deepEqual([r.bloqueado, r.sinDecidir], [false, true], fallo.message);
  }
  const otraEscribio = base((t, op) => (t === 'studios' && op === 'escribir' ? { data: [], error: null } : undefined));
  assert.equal((await estado(agotada, otraEscribio, GRATIS_ENCENDIDO)).bloqueado, false, 'a la vez');
  const cadenaCaida = () => base((t) => (t === 'cadenas' ? { data: null, error: { message: 'caída' } } : undefined));
  assert.equal((await estado({ ...agotada, cadena_id: 'cad-1' }, cadenaCaida(), GRATIS_ENCENDIDO)).bloqueado, false, 'la cadena');
  assert.equal((await estado({ subscription_status: 'incomplete', cadena_id: 'cad-1' }, cadenaCaida(), GRATIS_ENCENDIDO)).bloqueado, false, 'la cadena, pagando');
});

test('lo que no es de paso sí cierra: si Stripe no conoce al cliente, preguntar otra vez no lo cambia', async () => {
  const nada = vacia();
  const desconocido = stripeCon(Object.assign(new Error('No such customer'), { statusCode: 400, code: 'resource_missing' }));
  const r = await estado({ subscription_status: 'trial_expirado', subscription_id: null, stripe_customer_id: 'cus_de_otra_cuenta' }, nada, GRATIS_ENCENDIDO, desconocido);
  assert.equal(r.bloqueado, true);
  assert.deepEqual(nada.escrituras, [], 'ni se convierte ni se toca nada');
});

test('la prueba agotada pasa al plan gratis y queda abierta', async () => {
  const b = base((t, op) => (t === 'uso_plan_gratis' && op === 'leer' ? { data: [], error: null } : undefined));
  const r = await estado({ subscription_status: 'trial_expirado', subscription_id: null, stripe_customer_id: 'cus_1' }, b, GRATIS_ENCENDIDO, stripeCon(['canceled']));
  assert.equal(r.subscriptionStatus, 'gratis');
  assert.equal(r.bloqueado, false);
  assert.equal(b.escrituras[0], 'studios.update');
});

test('si Stripe confirma que paga y la base no lo sabe, abierto; con la suscripción impagada en Stripe, cerrado', async () => {
  const sinPagarAqui = { subscription_status: 'trial_expirado', subscription_id: null, stripe_customer_id: 'cus_1' };
  for (const s of ['active', 'trialing', 'past_due']) {
    const { admin, escrituras } = vacia();
    const r = await estado(sinPagarAqui, { admin }, GRATIS_ENCENDIDO, stripeCon([s]));
    assert.equal(r.bloqueado, false, s);
    // Se sabe: no es «ahora no lo sé», que a quien ya lo tenía cerrado no le abriría.
    assert.equal(r.sinDecidir, false, s);
    assert.equal(r.subscriptionStatus, 'trial_expirado', 'el estado de la base no se toca desde aquí');
    assert.deepEqual(escrituras, []);
  }
  assert.equal((await estado({ ...sinPagarAqui, subscription_status: 'canceled' }, vacia(), GRATIS_ENCENDIDO, stripeCon(['active']))).bloqueado, false);
  assert.equal((await estado(sinPagarAqui, vacia(), GRATIS_ENCENDIDO, stripeCon(['unpaid']))).bloqueado, true);
  assert.equal((await estado(sinPagarAqui, vacia(), GRATIS_ENCENDIDO, stripeCon(['unpaid', 'active']))).bloqueado, false);
});

test('antes de cerrar se pregunta a Stripe, sea cual sea el motivo: si paga, no se cierra ni se deja escrito', async () => {
  const cliente = { stripe_customer_id: 'cus_1' };
  const casos: [string, Partial<FilaEstadoPanel>, () => ReturnType<typeof base>, Record<string, string>][] = [
    ['margen acabado', { ...cliente, subscription_status: 'gratis', subscription_id: null }, () => uso(900, '2026-12-01'), GRATIS_ENCENDIDO],
    ['gratis ya cerrado', { ...cliente, subscription_status: 'gratis_cerrado', subscription_id: null }, () => uso(900, '2026-12-01'), GRATIS_ENCENDIDO],
    ['impagada', { ...cliente, subscription_status: 'unpaid' }, vacia, GRATIS_ENCENDIDO],
    ['sin plan gratis para él', { ...cliente, subscription_status: 'canceled' }, vacia, {}],
    ['prueba agotada', { ...cliente, subscription_status: 'trialing', subscription_id: null, trial_ends_at: '2026-12-25T11:59:00Z' }, vacia, {}],
  ];
  for (const [que, o, bd, entorno] of casos) {
    const pagando = bd();
    assert.equal((await estado(o, pagando, entorno, stripeCon(['active']))).bloqueado, false, que);
    assert.deepEqual(pagando.escrituras, [], que);
    const caido = bd();
    const r = await estado(o, caido, entorno, stripeCon(new Error('sin red')));
    assert.deepEqual([r.bloqueado, r.sinDecidir], [false, true], `${que}: Stripe no contesta`);
    assert.deepEqual(caido.escrituras, [], que);
    assert.equal((await estado(o, bd(), entorno, stripeCon(['canceled']))).bloqueado, true, `${que}: no paga`);
    const primera = { status: 'active', latest_invoice: { billing_reason: 'subscription_create', status: 'open' } };
    assert.equal((await estado(o, bd(), entorno, stripeCon([primera]))).bloqueado, true, `${que}: el primer pago, sin cobrar`);
  }
});

test('el límite de espera es del total: con Stripe lento, no se suman las llamadas de dos clientes ni la de la factura', { timeout: 5_000 }, async () => {
  const nunca = () => new Promise<never>(() => {});
  const cadena = () => base((t, op) => (op === 'escribir' ? undefined
    : t === 'cadenas' ? { data: { subscription_status: 'canceled', subscription_id: null, stripe_customer_id: 'cus_cadena' }, error: null }
      : t === 'studios' ? { data: [{ id: 'st-principal' }], error: null } : undefined));
  // La primera contesta; la segunda no llega nunca. Sin un límite del total, esto no terminaría.
  const segundoCliente = { subscriptions: { list: ({ customer }: { customer: string }) => (customer === 'cus_1' ? Promise.resolve({ data: [] }) : nunca()) }, checkout: { sessions: { list: async () => ({ data: [] }) } } } as never;
  const conFactura = base((t, op) => (t === 'studios' && op === 'leer' ? { data: { factura_pendiente_id: 'in_1' }, error: null } : undefined));
  const factura = { ...(stripeCon(['active']) as object), invoices: { retrieve: nunca } } as never;
  for (const [que, bd, o, stripe] of [
    ['dos clientes', cadena(), { cadena_id: 'cad-1' }, segundoCliente], ['la primera factura', conFactura, {}, factura],
  ] as const) {
    const r = await estadoDelPanel(bd.admin, fila({ subscription_status: 'canceled', stripe_customer_id: 'cus_1', ...o }), AHORA, { entorno: {}, stripe, esperaStripeMs: 30 });
    assert.deepEqual([r.bloqueado, r.sinDecidir], [false, true], que);
    assert.deepEqual(bd.escrituras, [], `${que}: cortado, no deja nada a medias`);
  }
});

test('una sede: la abre la suscripción de su cadena, no la de otra sede con el mismo cliente', async () => {
  const cadena = () => base((t, op) => (op === 'escribir' ? undefined
    : t === 'cadenas' ? { data: { subscription_status: 'canceled', subscription_id: null, stripe_customer_id: 'cus_1' }, error: null }
      : t === 'studios' ? { data: [{ id: 'st-principal' }], error: null } : undefined));
  const sede = { subscription_status: 'canceled', cadena_id: 'cad-1', stripe_customer_id: 'cus_1' };
  const con = async (metadata: Record<string, string>) => (await estado(sede, cadena(), GRATIS_ENCENDIDO, stripeCon([{ status: 'active', metadata }]))).bloqueado;
  assert.equal(await con({ cadenaId: 'cad-1' }), false);
  assert.equal(await con({ studioId: 'st-principal' }), true);
});

test('un pago a medias en plena prueba no quita los días que quedan', async () => {
  const o = { subscription_status: 'incomplete', trial_ends_at: '2026-12-27T00:00:00Z' };
  assert.equal((await estado(o)).bloqueado, false);
  assert.equal((await estado({ ...o, trial_ends_at: '2026-12-24T00:00:00Z' })).bloqueado, true, 'con la prueba acabada, sí');
});

test('un pago a medias no abre a quien no tenía acceso: sin plan gratis, o en una sede que no es la principal', async () => {
  assert.equal((await estado({ subscription_status: 'incomplete' })).bloqueado, true);
  const secundaria = base((t, op) => (op === 'escribir' ? undefined
    : t === 'cadenas' ? { data: { subscription_status: 'canceled', subscription_id: null, stripe_customer_id: null }, error: null }
      : t === 'studios' ? { data: [{ id: 'st-principal' }], error: null } : undefined));
  assert.equal((await estado({ subscription_status: 'incomplete', cadena_id: 'cad-1' }, secundaria, GRATIS_ENCENDIDO)).bloqueado, true);
});

test('sin cobro forzoso, o sin poder pagar, no se cierra a nadie', async () => {
  for (const k of ['BILLING_ENFORCED', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_CADENA'] as const) {
    process.env[k] = '';
    try { assert.equal((await estado({ subscription_status: 'canceled' })).bloqueado, false, k); } finally { process.env[k] = ENTORNO[k]; }
  }
});

test('panelCerrado: lo mismo desde una ruta; sin poder leer el estudio, abierto', async () => {
  const con = (r: Respuesta) => base((t, op) => (t === 'studios' && op === 'leer' ? r : undefined)).admin;
  assert.equal(await panelCerrado(con({ data: fila({ subscription_status: 'canceled' }), error: null }), 'st-1'), true);
  assert.equal(await panelCerrado(con({ data: fila(), error: null }), 'st-1'), false);
  assert.equal(await panelCerrado(con({ data: null, error: { message: 'caída' } }), 'st-1'), false);
});

const RAIZ = join(import.meta.dirname, '../..');
const leer = (r: string) => readFileSync(join(RAIZ, r), 'utf8');

test('la puerta del panel usa este cálculo y un fallo al leer el estudio no es «sin plan»', () => {
  const ruta = leer('app/api/billing/status/route.ts');
  assert.match(ruta, /await estadoDelPanel\(\s*admin, .+\{ esperaStripeMs: /, 'con un límite: Manager repite la pregunta');
  assert.doesNotMatch(ruta, /accesoProducto|BILLING_ENFORCED === /, 'no lo vuelve a calcular');
  assert.ok(ruta.indexOf('if (error || !studio) return errorInterno(') < ruta.indexOf('await estadoDelPanel('));
  assert.match(ruta, /sinDecidir \? \{ sinDecidir: true \}/);
  assert.match(leer('components/manager/use-bloqueo.ts'), /if \(estado\.sinDecidir\) throw/);
  assert.match(leer('lib/billing/estado-panel.ts'), /\{ esperaStripeMs: ESPERA_STRIPE_MS \}/, 'quien lee un QR no espera a Stripe lo que quiera');
});

test('con el panel cerrado, el equipo no lee QR ni abre la puerta: toda ruta que lo hace lo mira antes', () => {
  const rutas = readdirSync(join(RAIZ, 'app/api'), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('route.ts')).map((f) => `app/api/${f}`);
  const ACTUA = /(?:abrirPuertaDelEstudio|escanearQr|decidirEscaneo|abrirPuertaTrasEscaneo)\((?=admin|sesion)/;
  const delEquipo = rutas.filter((r) => ACTUA.test(leer(r)) && !r.includes('/portal/'));
  assert.deepEqual(delEquipo.sort(), [
    'app/api/acceso/decidir/route.ts', 'app/api/acceso/escanear/route.ts', 'app/api/acceso/puerta/route.ts', 'app/api/integrations/kisi/abrir/route.ts',
  ]);
  for (const r of delEquipo) {
    const src = leer(r);
    const guarda = src.search(/const bloqueo = await bloqueoPanelCerrado\((?:actor|sesion)\.studioId\);\n\s*if \(bloqueo\) return bloqueo;/);
    assert.ok(guarda > 0 && guarda < src.search(ACTUA), r);
  }
});
