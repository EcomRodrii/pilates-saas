import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as modulo from 'node:module';
import { idsDe } from '../billing/ids-compra.ts';

// Webhook perdido en una compra de clase por sesión de Checkout (Bizum o enlace de WhatsApp). Son reales el
// conciliador, el barrido, `reservarClasePagada` y la fila del pago; se sustituyen la entrega, la RPC de plaza
// y los avisos. La base es de memoria y su RPC copia las transiciones de `registrar_resultado_pago_clase`.
type Fila = Record<string, unknown> & { id: string };
const t = {
  tablas: {} as Record<string, Fila[]>,
  entregas: 0, intentos: 0, avisos: 0, sellados: [] as string[],
  plaza: 'ok' as 'ok' | 'error' | 'llena', caerTrasEntregar: false, retener: false, cargo: {} as Record<string, boolean | number>,
  matriculas: [] as (string | null)[], reversiones: [] as string[], disputa: 'needs_response', disputado: 1500, fallosDeRegistro: 0, devuelto: false,
  idsDe,
};
(globalThis as Record<string, unknown>).__pago = t;

const SUSTITUTOS: Record<string, string> = {
  '/lib/billing/entregar-plan-comprado.ts': `
    export * from 'REAL';
    export async function entregarPlanComprado(_a, c) {
      const t = globalThis.__pago, ids = t.idsDe(c.sessionId);
      t.entregas++;
      const poner = (tabla, f) => { if (!t.tablas[tabla].some(x => x.id === f.id)) t.tablas[tabla].push(f); };
      poner('recibos', { id: ids.reciboId, studio_id: c.studioId, socio_id: c.socioId, estado: 'COBRADO', suscripcion_id: t.retener ? null : ids.suscripcionId });
      poner('suscripciones', { id: ids.suscripcionId, studio_id: c.studioId, sesiones_restantes: 1 });
      if (t.caerTrasEntregar) throw new Error('el proceso muere');
      return { ok: true, reciboId: ids.reciboId, socioId: c.socioId, suscripcionId: ids.suscripcionId, fichaCreada: false };
    }`,
  '/lib/db/supabase-data-admin.ts': `
    export * from 'REAL';
    export async function reservarPlazaTrasPagoPublico(p) {
      const t = globalThis.__pago, id = t.idsDe(p.paymentIntentId).reservaId;
      const ya = t.tablas.reservas.find(r => r.id === id);
      if (ya) return { ok: true, estado: ya.estado, reservaId: id };
      t.intentos++;
      if (t.plaza === 'error') return { ok: false, motivo: 'error', detalle: 'base caída' };
      if (t.plaza === 'llena') return { ok: false, motivo: 'sesion-invalida', detalle: 'clase completa' };
      t.tablas.reservas.push({ id, studio_id: p.studioId, estado: 'CONFIRMADA', bono_suscripcion_id: p.suscripcionEntregadaId });
      return { ok: true, estado: 'CONFIRMADA', reservaId: id };
    }`,
  '/lib/billing/procesar-reembolso.ts': `
    export * from 'REAL';
    export async function procesarChargeRefunded(_a, p) { globalThis.__pago.matriculas.push(p.reciboMatriculaId); globalThis.__pago.reversiones.push('reembolso ' + p.reciboId); return { ok: true, huboEfecto: true }; }
    export async function procesarDisputeClosed(_a, p) { globalThis.__pago.reversiones.push('disputa ' + p.reciboId); return { ok: true, huboEfecto: true }; }`,
  '/lib/notifications/emit.ts': `export async function emitirReservaPagadaSinPlaza() { globalThis.__pago.avisos++; }`,
  '/lib/whatsapp-chat/enlace-pago-servidor.ts': `export async function resolverEnlacePorPago() { return null; }`,
  '/lib/whatsapp-chat/pago-resultado-servidor.ts': `export async function notificarResultadoPagoWhatsApp() {}`,
};

// `registerHooks` existe en Node, pero los tipos instalados aún no lo declaran.
type Resuelto = { url: string; shortCircuit?: boolean };
type Ganchos = {
  resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resuelto): Resuelto;
  load(url: string, context: unknown, next: (u: string, c: unknown) => unknown): unknown;
};
(modulo as unknown as { registerHooks(g: Ganchos): void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context);
    if (r.url.endsWith('?real') || context.parentURL?.startsWith('sustituto:')) return r;
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    return { format: 'module', shortCircuit: true, source: SUSTITUTOS[clave].replace('REAL', `${real}?real`) };
  },
});

function rpc(nombre: string, a: Record<string, unknown>) {
  if (nombre !== 'registrar_resultado_pago_clase') return Promise.resolve({ data: [], error: null });
  const f = t.tablas.pagos_clase.find(x => x.id === a.p_id);
  if (!f) return Promise.resolve({ data: [], error: null });
  const de: Record<string, string[]> = {
    ABIERTO: ['PAGADO', 'CANCELADO', 'RESERVADA', 'COMPENSADA'],
    PAGADO: ['PAGADO', 'RESERVADA', 'COMPENSADA'], COMPENSADA: ['RESERVADA', 'CERRADA'],
  };
  const ok = de[f.estado as string]?.includes(a.p_estado as string) ?? false;
  if (ok) {
    if (f.estado === 'PAGADO' && a.p_estado === 'PAGADO') f.intentos_reserva = (f.intentos_reserva as number) + 1;
    f.estado = a.p_estado;
    if (a.p_motivo) f.motivo = a.p_motivo;
    if (a.p_suscripcion_id) f.suscripcion_id = a.p_suscripcion_id;
    f.actualizado_en = new Date().toISOString();
  }
  return Promise.resolve({ data: [{ estado: f.estado, motivo: f.motivo ?? null, cambiado: ok }], error: null });
}

function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = [];
  let cambio: Record<string, unknown> | null = null;
  let una = false;
  const q: Record<string | symbol, unknown> = new Proxy({}, {
    get(_o, k) {
      if (k === 'then') {
        const filas = (t.tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
        if (cambio) filas.forEach(f => Object.assign(f, cambio));
        return (ok: (v: unknown) => void) => ok({ data: una ? filas[0] ?? null : filas.map(f => ({ ...f })), error: null });
      }
      return (...a: unknown[]) => {
        const col = a[0] as string;
        if (k === 'eq') filtros.push(f => !(col in f) || f[col] === a[1]);
        if (k === 'in') filtros.push(f => (a[1] as unknown[]).includes(f[col]));
        if (k === 'lt') filtros.push(f => String(f[col]) < String(a[1]));
        if (k === 'update') cambio = a[0] as Record<string, unknown>;
        if (k === 'maybeSingle') una = true;
        if (k === 'gte') filtros.push(f => String(f[col]) >= String(a[1]));
        if (k === 'insert') {
          const fila = { ...(a[0] as Fila) };
          if (tabla === 'pagos_clase' && t.fallosDeRegistro > 0) { t.fallosDeRegistro--; return Promise.resolve({ error: { code: '08006', message: 'conexión perdida' } }); }
          if (t.tablas[tabla].some(x => x.id === fila.id)) return Promise.resolve({ error: { code: '23505' } });
          const ahora = new Date().toISOString();
          t.tablas[tabla].push({ intentos_reserva: 0, creado_en: ahora, actualizado_en: ahora, ...fila });
          return Promise.resolve({ error: null });
        }
        return q;
      };
    },
  });
  return q;
}
const admin = { from: consulta, rpc } as never;

const sesion = {
  id: 'cs_test_clase', status: 'complete', payment_status: 'paid', created: Math.floor(Date.now() / 1000) - 600,
  amount_total: 1500, payment_intent: 'pi_test_clase', customer: null,
  customer_details: { email: 'socia@example.test', name: 'Socia de prueba' },
  metadata: { studioId: 'studio-t', planId: 'plan-t', socioId: 'socia-1', sesionId: 'ses-9', whatsappPagoId: 'wa-1' },
};
const lista = (items: unknown[]) => () => (async function* () { yield* items; })();
const stripe = {
  disputes: { list: async () => ({ data: [{ id: 'dp_1', status: t.disputa, amount: t.disputado }] }) },
  refunds: { list: lista([{ status: 'succeeded' }]) },
  checkout: { sessions: { list: lista([sesion]), retrieve: async () => sesion } },
  paymentIntents: {
    list: lista([]),
    retrieve: async () => ({ id: 'pi_test_clase', status: 'succeeded', latest_charge: { amount: 1500, refunded: t.devuelto, amount_refunded: 0, disputed: false, ...t.cargo } }),
    update: async (id: string) => { t.sellados.push(id); return {}; },
  },
} as never;

const fila = () => t.tablas.pagos_clase[0];
const conciliar = async () => {
  const { conciliarEstudio } = await import('./conciliar-cobros.ts');
  await conciliarEstudio(admin, stripe, { id: 'studio-t', stripe_account_id: 'acct_test' });
};
/** Pasa el rato de espera del barrido y vuelve a conciliar. */
const horaDespues = async () => {
  for (const f of t.tablas.pagos_clase) f.creado_en = f.actualizado_en = new Date(Date.now() - 3_600_000).toISOString();
  await conciliar();
};
const morirTrasEntregar = async () => {
  t.caerTrasEntregar = true;
  await assert.rejects(conciliar(), /el proceso muere/);
  t.caerTrasEntregar = false;
  assert.equal(t.tablas.reservas.length, 0);
};

beforeEach(() => {
  t.tablas = { pagos_clase: [], recibos: [], suscripciones: [], reservas: [] };
  Object.assign(t, { entregas: 0, intentos: 0, avisos: 0, sellados: [], plaza: 'ok', caerTrasEntregar: false, devuelto: false, retener: false, cargo: {}, matriculas: [], reversiones: [], disputa: 'needs_response', disputado: 1500, fallosDeRegistro: 0 });
});

test('webhook perdido: entrega y reserva una sola vez, y queda el desenlace', async () => {
  await conciliar();
  await horaDespues();
  assert.deepEqual([t.entregas, t.intentos, t.tablas.reservas.length, fila().estado], [1, 1, 1, 'RESERVADA']);
});

test('muere tras entregar: el barrido reserva aunque el recibo ya excluya la sesión', async () => {
  await morirTrasEntregar();
  await horaDespues();
  assert.deepEqual([t.entregas, t.tablas.reservas.length, fila().estado], [1, 1, 'RESERVADA']);
});

test('si reservar falla, se sella igual y se reintenta tres veces como mucho', async () => {
  t.plaza = 'error';
  await conciliar();
  assert.deepEqual(t.sellados, ['pi_test_clase']);
  for (let i = 0; i < 6; i++) await horaDespues();
  assert.deepEqual([t.intentos, fila().estado, fila().motivo, t.avisos], [3, 'COMPENSADA', 'ERROR', 1]);
});

test('clase llena: desenlace terminal; si luego se libera plaza no se reserva sola', async () => {
  t.plaza = 'llena';
  await conciliar();
  t.plaza = 'ok';
  await horaDespues();
  assert.deepEqual([t.tablas.reservas.length, fila().estado, fila().motivo, t.avisos], [0, 'COMPENSADA', 'SIN_PLAZA', 1]);
});

test('reserva cancelada antes de anotarse el desenlace: no se reabre', async () => {
  await morirTrasEntregar();
  t.tablas.reservas.push({ id: idsDe('pi_test_clase').reservaId, studio_id: 'studio-t', estado: 'CANCELADA' });
  await horaDespues();
  assert.deepEqual([t.intentos, t.tablas.reservas[0].estado, fila().estado, t.avisos], [0, 'CANCELADA', 'COMPENSADA', 0]);
});

test('cobro devuelto antes de reservar: no se reserva y la fila se cierra', async () => {
  await morirTrasEntregar();
  t.devuelto = true;
  await horaDespues();
  assert.deepEqual([t.intentos, t.tablas.reservas.length, fila().estado, fila().motivo, t.avisos], [0, 0, 'COMPENSADA', 'PAGADO_SIN_USAR', 0]);
  assert.equal(t.reversiones[0], `reembolso ${idsDe('cs_test_clase').reciboId}`);
});

test('devuelto y recogido por el barrido: la matrícula sale de la fila, sin metadata en el cobro', async () => {
  await morirTrasEntregar();
  fila().matricula_centimos = 500;
  t.devuelto = true;
  await horaDespues();
  assert.deepEqual([...new Set(t.matriculas)], [idsDe('cs_test_clase').reciboMatriculaId]);
});

test('devolución parcial (p. ej. la matrícula): la clase se reserva igual', async () => {
  t.cargo = { amount_refunded: 500 };
  await conciliar();
  assert.deepEqual([t.tablas.reservas.length, fila().estado], [1, 'RESERVADA']);
});

test('disputa abierta: no se reserva ni se cierra, y el mostrador se entera', async () => {
  t.cargo = { disputed: true };
  await conciliar();
  assert.deepEqual([t.intentos, fila().estado, t.avisos, t.reversiones], [0, 'ABIERTO', 1, []]);
});

test('disputa ganada: la clase sigue pagada y se reserva', async () => {
  t.cargo = { disputed: true };
  await conciliar();
  t.disputa = 'won';
  await horaDespues();
  assert.deepEqual([t.tablas.reservas.length, fila().estado], [1, 'RESERVADA']);
});

test('disputa perdida: se cierra sin reserva y se revierte por el dueño de las disputas', async () => {
  t.cargo = { disputed: true };
  await conciliar();
  t.disputa = 'lost';
  await horaDespues();
  assert.deepEqual([t.tablas.reservas.length, fila().estado, t.reversiones[0]], [0, 'COMPENSADA', `disputa ${idsDe('cs_test_clase').reciboId}`]);
});

test('disputa perdida por menos de lo cobrado: la clase se reserva', async () => {
  Object.assign(t, { cargo: { disputed: true }, disputa: 'lost', disputado: 500 });
  await conciliar();
  assert.deepEqual([t.tablas.reservas.length, t.reversiones], [1, []]);
});

test('si la reversión no llegó a marcar REEMBOLSADA, el barrido insiste', async () => {
  t.devuelto = true;
  await conciliar();
  const primeras = t.reversiones.length;
  await conciliar();
  assert.ok(t.reversiones.length > primeras);
});

test('sin poder anotar el pago no se entrega; a la siguiente pasada, entero', async () => {
  t.fallosDeRegistro = 3;
  await conciliar();
  assert.deepEqual([t.entregas, t.tablas.recibos.length, t.tablas.pagos_clase.length], [0, 0, 0]);
  await conciliar();
  assert.deepEqual([t.entregas, t.tablas.reservas.length, fila().estado], [1, 1, 'RESERVADA']);
});

test('un fallo suelto al anotar se reintenta en el momento', async () => {
  t.fallosDeRegistro = 1;
  await conciliar();
  assert.deepEqual([t.entregas, fila().estado], [1, 'RESERVADA']);
});

test('cobro retenido «para revisar» y caída antes de cerrar la fila: no se da plaza sin entrega', async () => {
  t.retener = true;
  await morirTrasEntregar();
  await horaDespues();
  assert.deepEqual([t.intentos, fila().estado, fila().motivo], [0, 'COMPENSADA', 'ERROR']);
});

test('webhook y conciliador a la vez: una fila y una reserva', async () => {
  const { abrirPagoDeClaseDeSesion } = await import('../billing/pago-de-clase-sesion.ts');
  const { reservarClasePagada } = await import('../billing/reservar-clase-pagada.ts');
  const webhook = async () => {
    const registro = await abrirPagoDeClaseDeSesion(admin, 'studio-t', sesion as never);
    assert.ok(registro.ok);
    const pagoClaseId = registro.id;
    await reservarClasePagada(admin, {
      studioId: 'studio-t', sesionId: 'ses-9', socioId: 'socia-1', paymentIntentId: 'pi_test_clase', spotId: null,
      via: 'checkout', referencia: {}, pagoClaseId,
    });
  };
  await Promise.all([conciliar(), webhook()]);
  await horaDespues();
  await webhook(); // reentrega tardía
  assert.deepEqual([t.tablas.pagos_clase.length, t.tablas.reservas.length, fila().estado, t.avisos], [1, 1, 'RESERVADA', 0]);
});

test('el webhook abre la fila antes de entregar y se la pasa a la reserva', () => {
  const ruta = readFileSync(new URL('../../app/api/stripe/webhook/route.ts', import.meta.url), 'utf8');
  const abre = ruta.indexOf('const registro = await abrirPagoDeClaseDeSesion(');
  assert.ok(abre > 0 && abre < ruta.indexOf('sessionId: session.id,', abre));
  assert.ok(ruta.indexOf('if (!registro.ok) return NextResponse.json(', abre) < ruta.indexOf('sessionId: session.id,', abre));
  assert.ok(ruta.includes('pagoClaseId, pagadoEn: new Date(event.created * 1000).toISOString(),'));
});
