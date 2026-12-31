import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';

// Quién pone `pagadorVerificado`, ejecutando el POST real de /api/stripe/checkout y mirando lo que manda a Stripe.
// Stripe, la base, la sesión de usuario y el enlace de WhatsApp son de mentira; los datos, inventados.
type Fila = Record<string, unknown>;
const t = { tablas: {} as Record<string, Fila[]>, creadas: [] as Record<string, any>[], claves: [] as (string | undefined)[], stripe: null as unknown, admin: null as unknown, paginas: {} as Record<string, any>, stripeCaido: false, cupo: null as number | null };
(globalThis as Record<string, unknown>).__co = t;

const vacia = () => (async function* () {})();
t.stripe = {
  checkout: { sessions: {
    create: async (p: Record<string, any>, o?: { idempotencyKey?: string }) => {
      t.creadas.push(structuredClone(p)); t.claves.push(o?.idempotencyKey);
      const s = { id: `cs_${t.creadas.length}`, url: 'https://ejemplo.test/pagar', status: 'open', metadata: p.metadata };
      t.paginas[s.id] = s; return { ...s };
    },
    update: async () => ({}), list: vacia,
    expire: async (id: string) => { if (t.stripeCaido) throw new Error('sin conexión'); t.paginas[id].status = 'expired'; },
    retrieve: async (id: string) => { if (t.stripeCaido) throw new Error('sin conexión'); return { ...t.paginas[id] }; },
  } },
  paymentIntents: { list: vacia, search: async () => ({ data: [] }) },
  customers: { list: vacia },
  accounts: { retrieve: async () => ({}) },
};

const SUSTITUTOS: Record<string, string> = {
  '/lib/db/supabase-admin.ts': `export function getSupabaseAdmin() { return globalThis.__co.admin; }`,
  '/lib/auth-server.ts': `export * from 'REAL';
    export async function verificarUsuarioSupabase(req) {
      const quien = req.headers.get('authorization')?.slice('Bearer '.length);
      return quien ? { userId: quien, email: quien + '@example.test' } : null;
    }`,
  '/lib/db/supabase-data-admin.ts': `export * from 'REAL';
    export async function socioAutenticado(userId) { return userId === 'titular' ? 'socia-1' : userId === 'otra' ? 'socia-2' : null; }`,
  '/lib/whatsapp-chat/enlace-pago-servidor.ts': `export async function resolverEnlacePago() {
      return { ok: true, enlace: { id: 'wa-1', studioId: 'studio-t', planId: 'plan-t', sesionId: undefined, socioId: 'socia-1', importeCentimos: 6900 } };
    }`,
  '/lib/billing/billing-guard.ts': `export * from 'REAL'; export async function bloqueoCobroAClienta() { return null; }`,
  '/lib/db/preguntas-alta-admin.ts': `export * from 'REAL'; export async function bloqueoPorPreguntasAlta() { return null; }`,
  '/lib/politica-datos-servidor.ts': `export * from 'REAL'; export async function leerPoliticaEstudio() { return { ok: true }; }`,
  '/lib/rate-limit.ts': `export * from 'REAL'; export async function enforceRateLimit() { return null; }`,
  '/lib/billing/modo-stripe.ts': `export * from 'REAL';
    export function comprobarModoStripe() { return { puedeCobrar: true }; }
    export function comprobarParDeClaves() { return { ok: true }; }`,
};

type Resuelto = { url: string; shortCircuit?: boolean };
type Ganchos = {
  resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resuelto): Resuelto;
  load(url: string, context: unknown, next: (u: string, c: unknown) => unknown): unknown;
};
(modulo as unknown as { registerHooks(g: Ganchos): void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'stripe') return { url: 'sustituto:stripe|', shortCircuit: true };
    const r = nextResolve(specifier, context);
    if (r.url.endsWith('?real') || context.parentURL?.startsWith('sustituto:')) return r;
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    const source = clave === 'stripe' ? 'export default class Stripe { constructor() { return globalThis.__co.stripe; } }'
      : SUSTITUTOS[clave].replace('REAL', `${real}?real`);
    return { format: 'module', shortCircuit: true, source };
  },
});

function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = [];
  let una = false;
  let cambio: Fila | null = null;
  const q: Record<string | symbol, unknown> = new Proxy({}, {
    get(_o, k) {
      if (k === 'then') {
        const filas = (t.tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
        if (cambio) filas.forEach(f => Object.assign(f, cambio));
        return (ok: (v: unknown) => void) => ok({ data: una ? filas[0] ?? null : filas, count: filas.length, error: null });
      }
      return (...a: unknown[]) => {
        if (k === 'eq') filtros.push(f => !((a[0] as string) in f) || f[a[0] as string] === a[1]);
        if (k === 'maybeSingle' || k === 'single') una = true;
        if (k === 'lt') filtros.push(f => !((a[0] as string) in f) || String(f[a[0] as string]) < String(a[1]));
        if (k === 'gt') filtros.push(f => !((a[0] as string) in f) || (f[a[0] as string] != null && String(f[a[0] as string]) > String(a[1])));
        if (k === 'not') filtros.push(f => f[a[0] as string] != null);
        if (k === 'update') cambio = a[0] as Fila;
        return q;
      };
    },
  });
  return q;
}
// El cupo del plan como lo decide la base: cada clave aparta una plaza, y en una cuota su propia reserva con otra clave
// cuenta como «ya tienes una» (`tarifa_altas_reservar` y `cuota_reserva_online`).
const plazas = () => (t.tablas.tarifa_altas_plazas ??= []);
const rpc = async (nombre: string, a: Record<string, any> = {}) => {
  const si = (data: unknown) => ({ data, error: null });
  if (nombre === 'estado_venta_tarifa') return si('ABIERTA');
  if (nombre === 'tarifa_altas_reservar') {
    const ocupan = plazas().filter(p => p.estado === 'RESERVADA' && p.clave !== a.p_clave);
    const cuota = t.tablas.planes_tarifa[0].tipo === 'MENSUAL';
    if (cuota && ocupan.some(p => p.socio_id === a.p_socio_id)) return { data: null, error: { message: 'CUOTA_YA_ACTIVA' } };
    const suya = plazas().find(p => p.clave === a.p_clave && p.estado === 'RESERVADA');
    if (suya) return si(suya.id);
    if (t.cupo === null) return si(null);
    if (ocupan.length >= t.cupo) return { data: null, error: { message: 'CUPO_ALTAS_LLENO' } };
    const id = `plaza-${plazas().length + 1}`;
    plazas().push({ id, studio_id: 'studio-t', plan_id: 'plan-t', socio_id: a.p_socio_id, clave: a.p_clave, estado: 'RESERVADA', stripe_ref: null, expira_en: a.p_expira_en, intento: 0 });
    return si(id);
  }
  if (nombre === 'tarifa_altas_asignar_ref') {
    const p = plazas().find(x => x.id === a.p_id && x.estado === 'RESERVADA' && (x.stripe_ref === null || x.stripe_ref === a.p_ref));
    if (p) p.stripe_ref = a.p_ref;
    return si(!!p);
  }
  if (nombre === 'tarifa_altas_liberar_por_ref') {
    plazas().filter(x => x.stripe_ref === a.p_ref).forEach(x => { x.estado = 'LIBERADA'; });
    return si(true);
  }
  return si(null);
};
t.admin = { from: consulta, rpc };

beforeEach(() => {
  t.creadas = []; t.claves = []; t.paginas = {}; t.stripeCaido = false; t.cupo = null;
  t.tablas = {
    studios: [{ id: 'studio-t', stripe_account_id: 'acct_test', slug: 'estudio-t', compra_publica_modo: 'PERMITIR_INVITADA' }],
    planes_tarifa: [{ id: 'plan-t', studio_id: 'studio-t', nombre: 'Cuota', precio: 69, activo: true, tipo: 'MENSUAL', matricula: 0, periodicidad_meses: 1 }],
    socios: [{ id: 'socia-1', studio_id: 'studio-t', email: 'socia@example.test' }],
    recibos: [{ id: 'rec-1', studio_id: 'studio-t', socio_id: 'socia-1', importe: 69, concepto: 'Cuota', estado: 'PENDIENTE', es_renovacion: true, entrega_tipo: 'MENSUAL' }],
  };
  process.env.STRIPE_SECRET_KEY = 'sk_test_de_mentira';
});

const pagar = async (body: Record<string, unknown>, usuario?: string) => {
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('http://localhost/api/stripe/checkout', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(usuario ? { authorization: `Bearer ${usuario}` } : {}) },
  }));
  return { status: res.status, cuerpo: await res.json() as Record<string, unknown>, sesion: t.creadas.at(-1) };
};
const guardado = (s: Record<string, any> | undefined) => s?.payment_intent_data?.setup_future_usage ?? s?.payment_method_options?.card?.setup_future_usage;
const compra = { studioId: 'studio-t', planId: 'plan-t', socioId: 'socia-1', mayorDeEdad: true };

test('la titular con su sesión: marca puesta y tarjeta pedida', async () => {
  const r = await pagar(compra, 'titular');
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.sesion?.metadata.pagadorVerificado, '1');
  assert.equal(guardado(r.sesion), 'off_session');
  assert.equal(r.sesion?.custom_text, undefined);
});

test('la marca sale de la sesión, no del cuerpo: con la de otra persona se paga a su nombre', async () => {
  const r = await pagar(compra, 'otra');
  assert.equal(r.sesion?.metadata.socioId, 'socia-2');
});

test('sin sesión no se crea nada a nombre de una ficha', async () => {
  const r = await pagar(compra);
  assert.equal(r.status, 401);
  assert.equal(t.creadas.length, 0);
});

test('enlace de WhatsApp reenviado, aunque quien paga tenga sesión propia: ni marca ni tarjeta, y se dice dónde guardarla', async () => {
  for (const usuario of [undefined, 'otra', 'titular']) {
    const r = await pagar({ whatsappPagoToken: 'tok', mayorDeEdad: true }, usuario);
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.sesion?.metadata.socioId, 'socia-1');
    assert.equal(r.sesion?.metadata.pagadorVerificado, undefined);
    assert.equal(guardado(r.sesion), undefined);
    assert.match(r.sesion?.custom_text.submit.message, /no guarda tu tarjeta.*\/portal\/estudio-t\/perfil\/pago/);
  }
});

test('reenviar el mismo enlace manda lo mismo a Stripe', async () => {
  await pagar({ whatsappPagoToken: 'tok', mayorDeEdad: true });
  await pagar({ whatsappPagoToken: 'tok', mayorDeEdad: true });
  assert.deepEqual(t.creadas[1], t.creadas[0]);
});

const recibo = { studioId: 'studio-t', reciboId: 'rec-1' };

test('recibo: solo la titular con su sesión lleva la marca y deja tarjeta', async () => {
  for (const [usuario, esLaTitular] of [[undefined, false], ['otra', false], ['titular', true]] as const) {
    const r = await pagar(recibo, usuario);
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.sesion?.metadata.pagadorVerificado, esLaTitular ? '1' : undefined);
    assert.equal(guardado(r.sesion), esLaTitular ? 'off_session' : undefined);
    assert.equal(r.sesion?.custom_text === undefined, esLaTitular);
  }
});

test('la clave del plan está versionada: no choca con la de una sesión abierta antes del despliegue', async () => {
  await pagar(compra, 'titular');
  assert.match(t.claves[0]!, /^checkout-plan-v2-/);
});

// Reintento tras desplegar: la clave del plan cambió, y la página abierta antes sigue guardando la última plaza.
const enUnCuartoDeHora = () => new Date(Date.now() + 15 * 60_000).toISOString();
function pagoAbiertoAntes(estado = 'open', socio = 'socia-1') {
  t.cupo = 1;
  t.paginas.cs_antes = { id: 'cs_antes', url: 'https://ejemplo.test/antes', status: estado, metadata: { studioId: 'studio-t', planId: 'plan-t', socioId: socio } };
  t.tablas.tarifa_altas_plazas = [{ id: 'plaza-antes', studio_id: 'studio-t', plan_id: 'plan-t', socio_id: socio, clave: `checkout-plan-studio-t-plan-t-${socio}-dnone-card-29000000`, estado: 'RESERVADA', stripe_ref: 'cs_antes', expira_en: enUnCuartoDeHora(), intento: 0 }];
}
const reservadas = () => t.tablas.tarifa_altas_plazas.filter(p => p.estado === 'RESERVADA').map(p => p.stripe_ref);

for (const tipo of ['BONO', 'MENSUAL']) {
  test(`${tipo} con cupo: reintentar tras desplegar cierra su página de antes y no dice que no hay plaza`, async () => {
    pagoAbiertoAntes(); t.tablas.planes_tarifa[0].tipo = tipo;
    const r = await pagar(compra, 'titular');
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
    assert.equal(t.paginas.cs_antes.status, 'expired');
    // Un solo cobro pagable y una sola plaza apartada: la nueva.
    assert.deepEqual(reservadas(), ['cs_1']);
  });
}

test('si la de antes ya se pagó, no se abre otra', async () => {
  pagoAbiertoAntes('complete');
  const r = await pagar(compra, 'titular');
  assert.equal(r.status, 409);
  assert.equal(r.cuerpo.codigo, 'ya-pagado');
  assert.equal(t.creadas.length, 0);
});

test('sin poder cerrar la de antes no se cobra, y se dice hasta qué hora queda guardada', async () => {
  pagoAbiertoAntes(); t.stripeCaido = true;
  const r = await pagar(compra, 'titular');
  assert.equal(r.status, 503);
  assert.match(String(r.cuerpo.error), /a las \d{1,2}:\d{2}.*no se te ha cobrado nada/);
  assert.equal(t.creadas.length, 0);
  assert.deepEqual(reservadas(), ['cs_antes']);
});

test('la plaza de otra persona no se toca: ahí sí está agotado', async () => {
  pagoAbiertoAntes('open', 'socia-9');
  const r = await pagar(compra, 'titular');
  assert.equal(r.status, 409);
  assert.equal(t.paginas.cs_antes.status, 'open');
  assert.equal(t.creadas.length, 0);
});

test('una reserva ya vencida o sin vencimiento no frena la compra ni se toca', async () => {
  for (const expira of [new Date(Date.now() - 60_000).toISOString(), null]) {
    t.creadas = []; t.paginas = {}; pagoAbiertoAntes(); t.cupo = 2;
    Object.assign(t.tablas.tarifa_altas_plazas[0], { expira_en: expira, socio_id: null });
    t.stripeCaido = true;
    const r = await pagar(compra, 'titular');
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  }
});
