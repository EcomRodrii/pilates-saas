import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estadoDelPanel, type FilaEstadoPanel } from './estado-panel.ts';
import { correoCierreVinculo } from '../emails/tentare/cierre-vinculo.ts';
import { PLAN_INFO } from './entitlements.ts';

// Cuenta vinculada con el plazo heredado ya vencido: antes de cerrarla, aviso 48 h antes; si el vínculo es dudoso,
// revisión manual. Datos inventados.
const ENTORNO = {
  BILLING_ENFORCED: 'true', STRIPE_SECRET_KEY: 'clave-de-mentira', FOUNDING_GRATIS: '',
  STRIPE_PRICE_BASE: 'precio-base', STRIPE_PRICE_ESTUDIO: 'precio-estudio', STRIPE_PRICE_CADENA: 'precio-cadena',
};
const antes = Object.fromEntries(Object.keys(ENTORNO).map((k) => [k, process.env[k]]));
test.before(() => { Object.assign(process.env, ENTORNO); });
test.after(() => { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const AHORA = new Date('2026-12-27T12:00:00Z');
const mas = (horas: number) => new Date(AHORA.getTime() + horas * 3_600_000);
type Fila = Record<string, unknown>;

/** Lo que ocurre a la vez: se ejecuta justo antes de cada escritura. */
let antesDeEscribir: ((tabla: string) => void) | null = null;

/** Base en memoria con lo justo de PostgREST. `falla` hace que una tabla conteste error. */
function base(tablas: Record<string, Fila[]>, falla: string[] = []) {
  const admin = {
    // Como cerrar_gratis_vinculada.
    rpc: async (_n: string, a: Fila) => {
      antesDeEscribir?.('rpc');
      if (falla.includes('rpc')) return { data: null, error: { message: 'caída' } };
      const i = tablas.interruptor_cierre_vinculo?.[0];
      const s = tablas.studios.find(f => f.id === a.p_studio);
      const vale = !!i?.encendido && i.ciclo === a.p_ciclo && s?.subscription_status === 'gratis'
        && tablas.avisos_cierre_vinculo.some(f => f.ciclo === a.p_ciclo && f.cierra_el === a.p_cierra_el && !!f.enviado_en);
      if (vale) s!.subscription_status = 'gratis_cerrado';
      return { data: vale, error: null };
    },
    // La cuenta del titular: distinta del correo público del estudio.
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@cuenta.example` } } }) } },
    from(tabla: string) {
      const filas = (tablas[tabla] ??= []);
      const filtros: ((f: Fila) => boolean)[] = [];
      let cambio: Fila | null = null;
      let alta: Fila | null = null;
      const resuelve = (una = false) => {
        if (falla.includes(tabla) || (!alta && !cambio && falla.includes(`${tabla}.select`)) || (alta && falla.includes(`${tabla}.insert`)) || (cambio && falla.includes(`${tabla}.update`))) return Promise.resolve({ data: null, error: { message: 'caída' } });
        if (alta || cambio) antesDeEscribir?.(tabla);
        // Como el disparador: un aviso solo se escribe con el interruptor encendido y en su ciclo.
        if (tabla === 'avisos_cierre_vinculo' && (alta || cambio)) {
          const i = tablas.interruptor_cierre_vinculo?.[0];
          const ciclos = alta ? [alta.ciclo] : filas.filter(f => filtros.every(x => x(f))).map(f => f.ciclo);
          if (ciclos.some(c => !i?.encendido || c !== i.ciclo)) return Promise.resolve({ data: null, error: { message: 'ciclo no vigente' } });
        }
        if (alta) {
          if (tabla === 'avisos_cierre_vinculo' && filas.some(f => f.owner_auth_user_id === alta!.owner_auth_user_id && f.cierra_el === alta!.cierra_el && f.ciclo === alta!.ciclo)) {
            return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicada' } });
          }
          filas.push({ enviado_en: null, ...alta });
          return Promise.resolve({ data: null, error: null });
        }
        const hay = filas.filter(f => filtros.every(x => x(f)));
        if (cambio) for (const f of hay) Object.assign(f, cambio);
        return Promise.resolve({ data: una ? hay[0] ?? null : hay.map(f => ({ ...f })), error: null });
      };
      const q: Record<string, unknown> = {
        then: (si: (r: unknown) => unknown, no: (e: unknown) => unknown) => resuelve().then(si, no),
        single: () => resuelve(true), maybeSingle: () => resuelve(true),
        eq: (c: string, v: unknown) => { filtros.push(f => f[c] === v); return q; },
        is: (c: string, v: unknown) => { filtros.push(f => (f[c] ?? null) === v); return q; },
        in: (c: string, v: unknown[]) => { filtros.push(f => v.includes(f[c])); return q; },
        insert: (v: Fila) => { alta = v; return q; },
        update: (v: Fila) => { cambio = v; return q; },
        delete: () => q, upsert: () => q,
        not: (c: string, _op: string, v: unknown) => { filtros.push(f => (f[c] ?? null) !== v); return q; },
      };
      for (const m of ['select', 'neq', 'or', 'order', 'limit', 'lt', 'gt']) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, tablas };
}

const estudio = (id: string, o: Fila = {}): Fila => ({
  id, nombre: `Estudio ${id}`, email: `${id}@example.com`, owner_auth_user_id: `duena-${id}`, subscription_status: 'gratis', ...o,
});
const uso = (studio_id: string, excedido_desde: string | null): Fila => ({
  studio_id, alumnas_activas: 1, reservas_30_dias: 100, excedido_desde, medido_en: AHORA.toISOString(), creado_en: '2026-11-01T00:00:00Z',
});
const vinculo = (motivo: 'stripe' | 'alumnas', o: Fila = {}): Fila => ({
  studio_id: 'nuevo', vinculado_id: 'viejo', motivo, cuenta: true, descartado_en: null, revisado_en: null, ...o,
});
const vinculada = (motivo: 'stripe' | 'alumnas', o: Fila = {}, desde = '2026-12-01') => base({
  studios: [estudio('nuevo'), estudio('viejo', { subscription_status: 'gratis_cerrado' })],
  uso_plan_gratis: [uso('nuevo', desde), uso('viejo', desde)],
  vinculos_cuentas_gratis: [vinculo(motivo, o)],
  avisos_cierre_vinculo: [],
  interruptor_cierre_vinculo: [{ id: true, encendido: true, ciclo: 1 }],
});

function panel(b: ReturnType<typeof base>, ahora = AHORA, envio: { falla?: boolean } = {}) {
  const enviados: { to: string }[] = [];
  const fila = { ...(b.tablas.studios[0] as object), plan: 'BASE', subscription_id: null, cadena_id: null, stripe_customer_id: null, supresion_pedida_en: null, trial_ends_at: null } as unknown as FilaEstadoPanel;
  return estadoDelPanel(b.admin, fila, ahora, {
    entorno: {}, stripe: null,
    enviarAvisoCierre: async (p: { to: string }) => { enviados.push(p); return { ok: !envio.falla }; },
  } as never).then(r => ({ ...r, enviados }));
}
const cerradaEnBase = (b: ReturnType<typeof base>) => b.tablas.studios[0].subscription_status === 'gratis_cerrado';

test('vínculo firme con el plazo vencido: primero se avisa al titular de la cuenta vinculada, sin cerrar', async () => {
  const b = vinculada('stripe');
  const r = await panel(b);
  assert.equal(r.bloqueado, false);
  assert.equal(cerradaEnBase(b), false);
  assert.deepEqual(r.enviados.map(e => e.to), ['duena-nuevo@cuenta.example']);
  assert.equal(r.gratis?.fase, 'MARGEN');
  assert.equal(r.gratis?.cierraEl, '2026-12-29');
});

test('idempotente: no se repite el correo, y a las 48 h del envío se cierra', async () => {
  const b = vinculada('stripe');
  await panel(b);
  for (const h of [0, 1, 47]) {
    const r = await panel(b, mas(h));
    assert.deepEqual([r.bloqueado, r.enviados.length], [false, 0], `${h} h`);
  }
  const fin = await panel(b, mas(48));
  assert.deepEqual([fin.bloqueado, fin.enviados.length, cerradaEnBase(b)], [true, 0, true]);
});

test('dos peticiones a la vez mandan un solo correo', async () => {
  const b = vinculada('stripe');
  const [a, c] = await Promise.all([panel(b), panel(b)]);
  assert.equal(a.enviados.length + c.enviados.length, 1);
  assert.equal(a.bloqueado || c.bloqueado, false);
});

test('si el correo no sale no corre el plazo, y se reintenta pasado un rato', async () => {
  const b = vinculada('stripe');
  assert.equal((await panel(b, AHORA, { falla: true })).bloqueado, false);
  assert.equal((await panel(b, mas(0.05))).enviados.length, 0, 'aún reclamado');
  const luego = await panel(b, mas(100));
  assert.deepEqual([luego.bloqueado, luego.enviados.length], [false, 1], 'el plazo empieza con el envío bueno');
});

test('dos días antes del final ya se avisa, y la fecha heredada no se atrasa ni se reinicia', async () => {
  const b = vinculada('stripe', {}, '2026-12-22'); // margen de 7 días: cierra el 29
  const r = await panel(b);
  assert.equal(r.enviados.length, 1);
  assert.equal(r.gratis?.cierraEl, '2026-12-29');
  assert.equal(b.tablas.uso_plan_gratis[0].excedido_desde, '2026-12-22');
  assert.equal((await panel(b, mas(48))).bloqueado, true);
});

test('vínculo dudoso (solo clientes en común): sin cierre ni correo hasta que se revise', async () => {
  const b = vinculada('alumnas');
  const r = await panel(b, mas(500));
  assert.deepEqual([r.bloqueado, r.enviados.length, cerradaEnBase(b)], [false, 0, false]);
  assert.equal(r.gratis?.enRevision, true);
  assert.equal(r.gratis?.cierraEl, null);
  b.tablas.vinculos_cuentas_gratis[0].revisado_en = AHORA.toISOString();
  const confirmado = await panel(b, mas(500));
  assert.deepEqual([confirmado.bloqueado, confirmado.enviados.length], [false, 1], 'confirmado: aviso y 48 h');
  assert.equal((await panel(b, mas(548))).bloqueado, true);
});

test('sin poder guardar o leer el aviso no se cierra una cuenta vinculada', async () => {
  const b = vinculada('stripe');
  const r = await panel(base(b.tablas, ['avisos_cierre_vinculo']));
  assert.deepEqual([r.bloqueado, r.enviados.length], [false, 0]);
});

test('sin vínculo (o descartado) se cierra como siempre, sin correo', async () => {
  for (const o of [{ descartado_en: AHORA.toISOString() }, { cuenta: false }]) {
    const b = vinculada('stripe', o);
    const r = await panel(b);
    assert.deepEqual([r.bloqueado, r.enviados.length], [true, 0]);
  }
});

test('lo ya cerrado sigue cerrado', async () => {
  const b = vinculada('stripe');
  b.tablas.studios[0].subscription_status = 'gratis_cerrado';
  const r = await panel(b);
  assert.deepEqual([r.bloqueado, r.enviados.length], [true, 0]);
});

test('el aviso dice 48 horas, sin fechas, para que un reintento mande el mismo correo', () => {
  const c = correoCierreVinculo({ estudioNombre: 'Sala', urlPlan: 'https://example.com/suscripcion', horas: 48 });
  assert.match(c.asunto, /48 horas/);
  assert.match(c.html, /no se cerrará antes de 48 horas/);
  // Con un vínculo de por medio no se promete el cierre, solo que puede pasar.
  assert.match(c.html, /puede cerrarse/);
  assert.doesNotMatch(c.html, /se cierra hasta|va a cerrarse/);
  assert.match(c.html, /href="https:\/\/example\.com\/suscripcion"/);
  assert.ok(c.html.includes(`${PLAN_INFO.BASE.precioMes} €/mes`));
  assert.equal(c.html, correoCierreVinculo({ estudioNombre: 'Sala', urlPlan: 'https://example.com/suscripcion', horas: 48 }).html);
});

test('con el cobro forzoso apagado no se avisa ni se deja escrita cerrada una cuenta vinculada', async () => {
  process.env.BILLING_ENFORCED = 'false';
  try {
    const b = vinculada('stripe');
    const r = await panel(b);
    assert.deepEqual([r.bloqueado, r.enviados.length, cerradaEnBase(b)], [false, 0, false]);
  } finally { process.env.BILLING_ENFORCED = 'true'; }
});

test('vínculo dudoso pero pasa el límite él solo: se cierra, pero con su margen entero y no con la fecha del otro', async () => {
  const b = vinculada('alumnas');
  b.tablas.uso_plan_gratis[0].reservas_30_dias = 400;
  const r = await panel(b);
  assert.deepEqual([r.bloqueado, r.enviados.length], [false, 1]);
  assert.deepEqual([r.gratis?.avisoDeCierre, r.gratis?.cierraEl], [true, '2027-01-03']);
  assert.equal((await panel(b, mas(48))).bloqueado, false, '48 h no bastan');
  b.tablas.vinculos_cuentas_gratis[0].revisado_en = AHORA.toISOString();
  assert.equal((await panel(b, mas(72))).bloqueado, false, 'confirmarlo no acorta lo que dijo el correo');
  assert.equal((await panel(b, mas(7 * 24))).bloqueado, true);
});

test('si falla apuntar el aviso o marcarlo como enviado, no se cierra', async () => {
  const sinApuntar = await panel(base(vinculada('stripe').tablas, ['avisos_cierre_vinculo.insert']));
  assert.deepEqual([sinApuntar.bloqueado, sinApuntar.enviados.length], [false, 0]);
  const b = base(vinculada('stripe').tablas, ['avisos_cierre_vinculo.update']);
  await panel(b);
  assert.equal((await panel(b, mas(500))).bloqueado, false);
});

test('con Stripe diciendo que paga o sin contestar, ni aviso ni cierre', async () => {
  for (const respuesta of [{ data: [{ id: 'sub_1', status: 'active' }] }, new Error('sin red')]) {
    const b = vinculada('stripe');
    b.tablas.studios[0].stripe_customer_id = 'cus_1';
    const stripe = { subscriptions: { list: async () => { if (respuesta instanceof Error) throw respuesta; return respuesta; } }, checkout: { sessions: { list: async () => ({ data: [] }) } } };
    const fila = { ...(b.tablas.studios[0] as object), plan: 'BASE', subscription_id: null, cadena_id: null, supresion_pedida_en: null, trial_ends_at: null } as unknown as FilaEstadoPanel;
    let enviados = 0;
    const r = await estadoDelPanel(b.admin, fila, AHORA, { entorno: {}, stripe: stripe as never, enviarAvisoCierre: async () => { enviados++; return { ok: true }; } });
    assert.deepEqual([r.bloqueado, enviados, cerradaEnBase(b)], [false, 0, false]);
  }
});

test('si el envío falla con el margen casi agotado, la pantalla no sigue prometiendo la fecha heredada', async () => {
  const b = vinculada('stripe', {}, '2026-12-21'); // margen de 7 días: acaba el 28, mañana
  const r = await panel(b, AHORA, { falla: true });
  assert.deepEqual([r.bloqueado, r.gratis?.avisoDeCierre, r.gratis?.cierraEl], [false, true, '2026-12-29']);
  assert.equal(b.tablas.uso_plan_gratis[0].excedido_desde, '2026-12-21', 'la gracia no se toca');
});

// ── Interruptor persistido (interruptor_cierre_vinculo) ──────────────────────
type B = ReturnType<typeof base>;
const interruptor = (b: B) => b.tablas.interruptor_cierre_vinculo[0];
const apagar = (b: B) => { interruptor(b).encendido = false; };
/** Lo que hace la base: el disparador sube el ciclo solo al pasar de apagado a encendido. */
const encender = (b: B) => { const f = interruptor(b); if (!f.encendido) f.ciclo = Number(f.ciclo) + 1; f.encendido = true; };
const nada = (r: Awaited<ReturnType<typeof panel>>, b: B, que = '') =>
  assert.deepEqual([r.bloqueado, r.enviados.length, cerradaEnBase(b)], [false, 0, false], que);

test('apagado, sin fila o con un ciclo desconocido: ni correo ni cierre, sin fecha inventada', async () => {
  for (const fila of [[], [{ id: true, encendido: false, ciclo: 3 }], [{ id: true, encendido: true, ciclo: 0 }], [{ id: true, encendido: 'true', ciclo: 1 }], [{ id: true, encendido: true }]]) {
    for (const [motivo, reservas] of [['stripe', 100], ['stripe', 400], ['alumnas', 400]] as const) {
      const b = vinculada(motivo);
      b.tablas.uso_plan_gratis[0].reservas_30_dias = reservas;
      b.tablas.interruptor_cierre_vinculo = fila.map(f => ({ ...f }));
      const r = await panel(b, mas(500));
      nada(r, b, JSON.stringify(fila));
      assert.deepEqual([r.gratis?.enRevision, r.gratis?.cierraEl], [true, null]);
      assert.equal(b.tablas.avisos_cierre_vinculo.length, 0);
    }
  }
});

test('apagado: la no vinculada y la ya cerrada siguen igual', async () => {
  const sin = vinculada('stripe', { cuenta: false });
  apagar(sin);
  assert.equal((await panel(sin)).bloqueado, true);
  const cerrada = vinculada('stripe');
  apagar(cerrada);
  cerrada.tablas.studios[0].subscription_status = 'gratis_cerrado';
  assert.equal((await panel(cerrada)).bloqueado, true);
});

test('apagar y encender sin ninguna visita: aviso nuevo, uno solo, 48 h desde él y el historial intacto', async () => {
  const b = vinculada('stripe');
  assert.equal((await panel(b)).enviados.length, 1);
  const historia = { ...b.tablas.avisos_cierre_vinculo[0] };
  apagar(b); encender(b); encender(b); // repetir «encender» no abre otro ciclo
  assert.equal(interruptor(b).ciclo, 2);
  const [a, c] = await Promise.all([panel(b, mas(500)), panel(b, mas(500))]);
  assert.equal(a.enviados.length + c.enviados.length, 1);
  assert.equal(a.bloqueado || c.bloqueado, false);
  for (const h of [501, 520, 547]) nada(await panel(b, mas(h)), b, `${h}`);
  assert.equal((await panel(b, mas(548))).bloqueado, true);
  assert.deepEqual(b.tablas.avisos_cierre_vinculo[0], historia);
  assert.equal(b.tablas.avisos_cierre_vinculo.length, 2);
  assert.equal(b.tablas.uso_plan_gratis[0].excedido_desde, '2026-12-01');
});

test('sin poder leer o escribir tras reactivar: nunca cierra con el aviso viejo', async () => {
  for (const falla of ['interruptor_cierre_vinculo', 'avisos_cierre_vinculo.select', 'avisos_cierre_vinculo.insert', 'avisos_cierre_vinculo.update']) {
    const b = vinculada('stripe');
    await panel(b);
    apagar(b); encender(b);
    for (const h of [500, 900]) assert.equal((await panel(base(b.tablas, [falla]), mas(h))).bloqueado, false, falla);
    assert.equal(cerradaEnBase(b), false);
  }
});

test('correo fallido: reintenta con el mismo ciclo, sin duplicar filas, y el plazo empieza con el envío bueno', async () => {
  const b = vinculada('stripe');
  await panel(b, AHORA, { falla: true });
  apagar(b);
  nada(await panel(b, mas(100)), b);
  encender(b);
  await panel(b, mas(101), { falla: true });
  const r = await panel(b, mas(102));
  assert.deepEqual([r.bloqueado, r.enviados.length], [false, 1]);
  assert.equal(b.tablas.avisos_cierre_vinculo.length, 2);
  nada(await panel(b, mas(149)), b);
  assert.equal((await panel(b, mas(150))).bloqueado, true);
});

test('la migración: nace apagado, el ciclo solo lo sube el disparador y la app no puede insertar ni borrar', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261227090000_aviso_cierre_vinculo.sql', import.meta.url), 'utf8');
  assert.match(sql, /encendido boolean not null default false/);
  assert.match(sql, /new\.ciclo := old\.ciclo \+ case when new\.encendido and not old\.encendido then 1 else 0 end;/);
  assert.match(sql, /before update on public\.interruptor_cierre_vinculo/);
  assert.match(sql, /revoke all on public\.interruptor_cierre_vinculo from public, anon, authenticated, service_role;\s*grant select, update on/);
  assert.doesNotMatch(sql, /set encendido = true(?![^\n]*where id;)/);
});

async function mientras(tabla: string, f: () => void, prueba: () => Promise<void>) {
  antesDeEscribir = (t) => { if (t === tabla) f(); };
  try { await prueba(); } finally { antesDeEscribir = null; }
}

test('carrera: apagar (o apagar y encender) justo al cerrar no cierra ni enseña cerrado', async () => {
  for (const cambio of [apagar, (b: B) => { apagar(b); encender(b); }]) {
    const b = vinculada('stripe');
    await panel(b);
    await mientras('rpc', () => cambio(b), async () => {
      const r = await panel(b, mas(48));
      assert.deepEqual([r.bloqueado, cerradaEnBase(b), r.gratis?.enRevision], [false, false, true]);
    });
  }
  const b = vinculada('stripe');
  await panel(b);
  assert.equal((await panel(base(b.tablas, ['rpc']), mas(48))).bloqueado, false);
});

test('carrera: apagar antes de apuntar el aviso no envía; con el envío en vuelo no lo confirma', async () => {
  const antes = vinculada('stripe');
  await mientras('avisos_cierre_vinculo', () => apagar(antes), async () => {
    const r = await panel(antes);
    nada(r, antes);
    assert.equal(antes.tablas.avisos_cierre_vinculo.length, 0);
  });
  // En vuelo: el proveedor ya lo tiene (no se puede parar), pero no cuenta como avisado.
  const b = vinculada('stripe');
  let escrituras = 0;
  await mientras('avisos_cierre_vinculo', () => { if (++escrituras === 2) { apagar(b); encender(b); } }, async () => {
    const r = await panel(b);
    assert.deepEqual([r.bloqueado, r.enviados.length, b.tablas.avisos_cierre_vinculo[0].enviado_en], [false, 1, null]);
  });
  assert.equal((await panel(b, mas(500))).enviados.length, 1, 'el ciclo nuevo avisa de nuevo');
});

test('la migración condiciona en la base el aviso y el cierre al ciclo encendido', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261227090000_aviso_cierre_vinculo.sql', import.meta.url), 'utf8');
  assert.equal(sql.match(/where id and encendido and ciclo = (new\.ciclo|p_ciclo) for share/g)?.length, 2);
  assert.match(sql, /before insert or update on public\.avisos_cierre_vinculo/);
  assert.match(sql, /revoke all on function public\.cerrar_gratis_vinculada\(text, uuid, date, bigint\) from public, anon, authenticated;/);
});
