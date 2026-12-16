// Ejecuta el cron DE VERDAD (`procesarRenovacionesEstudio`) contra una base de datos
// en memoria con datos ficticios, dos veces seguidas en cada caso. Solo se sustituyen
// el cliente de Supabase, el de Inngest, los avisos y la entrega de renovaciones.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { soloDebeElAlta, idReciboDeAlta, type ReciboDeLaSocia } from './renovacion-con-alta-pendiente.ts';

const raiz = new URL('../../', import.meta.url);
const virtual = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const dobles: Record<string, string> = {
  '@/lib/inngest/client': `export const inngest = { createFunction: (opciones, fn) => ({ opciones, fn }) };
    export const EVENTS = {}; export async function enviarFanOutEnLotes() {}`,
  '@/lib/db/supabase-admin': 'export const getSupabaseAdmin = () => globalThis.__bd;',
  '@/lib/supabase-data': 'export async function fetchAllRows() { return []; }',
  './estudios.ts': 'export async function idsEstudios() { return []; }',
  '@/lib/notifications/emit': `export async function emitirRenovacionSinTarjeta(_a, p) { globalThis.__avisos.push(p.reciboId); }`,
  '@/lib/billing/renovacion-server': 'export async function aplicarRenovacionServidor() { throw new Error("no debería entregarse nada"); }',
};
registerHooks({
  resolve(especificador, contexto, siguiente) {
    if (especificador === 'server-only') return { url: virtual(''), shortCircuit: true };
    if (dobles[especificador]) return { url: virtual(dobles[especificador]), shortCircuit: true };
    const base = especificador.startsWith('@/') ? new URL(especificador.slice(2), raiz)
      : especificador.startsWith('.') && contexto.parentURL?.startsWith('file:') ? new URL(especificador, contexto.parentURL)
      : null;
    if (base && !base.pathname.includes('/node_modules/')) {
      for (const ext of ['', '.ts', '.tsx', '/index.ts']) {
        const u = new URL(base.href + ext);
        if (/\.tsx?$/.test(u.pathname) && existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true };
      }
    }
    return siguiente(especificador, contexto);
  },
});

type Fila = Record<string, unknown>;
let tablas: Record<string, Fila[]>;

/** Lo justo de PostgREST para lo que lee y escribe este cron. */
function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = [];
  let cambios: Fila | null = null;
  let una = false;
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (c: string, v: unknown) => { filtros.push(f => f[c] === v); return q; },
    in: (c: string, v: unknown[]) => { filtros.push(f => v.includes(f[c])); return q; },
    is: (c: string, v: unknown) => { filtros.push(f => (f[c] ?? null) === v); return q; },
    not: (c: string, op: string, v: unknown) => { if (op === 'is') filtros.push(f => (f[c] ?? null) !== v); return q; },
    or: () => { filtros.push(f => !!f.stripe_payment_method_id || !!f.sepa_payment_method_id); return q; },
    lt: (c: string, v: string) => { filtros.push(f => String(f[c]) < v); return q; },
    lte: (c: string, v: string) => { filtros.push(f => String(f[c]) <= v); return q; },
    gte: (c: string, v: string) => { filtros.push(f => String(f[c]) >= v); return q; },
    like: (c: string, patron: string) => { const re = new RegExp(`^${patron.replaceAll('%', '.*')}$`); filtros.push(f => re.test(String(f[c]))); return q; },
    ilike: () => q,
    maybeSingle: () => { una = true; return q; },
    update: (v: Fila) => { cambios = v; return q; },
    insert: async (v: Fila) => {
      if (tablas[tabla].some(f => f.id === v.id)) return { error: { code: '23505', message: 'duplicado' } };
      tablas[tabla].push({ checkout_session_id: null, tras_cancelar_cuota: null, ...v });
      return { error: null };
    },
    then: (ok: (r: unknown) => unknown, mal: (e: unknown) => unknown) => {
      let filas = tablas[tabla].filter(f => filtros.every(p => p(f)));
      if (cambios) filas.forEach(f => Object.assign(f, cambios));
      filas = filas.map(f => tabla === 'suscripciones' ? { ...f, planes_tarifa: { tipo: 'MENSUAL' } } : { ...f });
      return Promise.resolve({ data: una ? filas[0] ?? null : filas, error: null }).then(ok, mal);
    },
  };
  return q;
}
const g = globalThis as unknown as { __bd: unknown; __avisos: string[] };
g.__bd = { from: consulta };

const { procesarRenovacionesEstudio } = await import('../inngest/renovaciones.ts');
const cron = (nowISO = '2031-01-02T08:00:00.000Z') => (procesarRenovacionesEstudio as unknown as { fn: (a: unknown) => Promise<unknown> }).fn({
  event: { data: { studioId: 'estudio-ficticio', nowISO } },
  step: { run: (_n: string, f: () => unknown) => f() },
});

const ALTA = idReciboDeAlta('sus-1');
const RENOVACION = 'rec-renov-sus-1-2031-01-sa';
const recibo = (id: string, mas: Fila = {}): Fila => ({
  id, studio_id: 'estudio-ficticio', socio_id: 'socia-1', suscripcion_id: 'sus-1', estado: 'PENDIENTE',
  es_renovacion: false, fecha_vencimiento: '2030-12-01', importe: 45, proximo_reintento: null,
  checkout_session_id: null, tras_cancelar_cuota: null, ...mas,
});
const ids = () => tablas.recibos.map(r => r.id).sort();

beforeEach(() => {
  process.env.RENOVACION_CON_ALTA_PENDIENTE = 'estudios:estudio-ficticio';
  g.__avisos = [];
  tablas = {
    studios: [{ id: 'estudio-ficticio', cobro_dia_1_activo: false }],
    // Con tarjeta guardada a propósito: es el caso en el que un fallo acabaría en un cobro.
    socios: [{ id: 'socia-1', studio_id: 'estudio-ficticio', activo: true, stripe_payment_method_id: 'pm_ficticio' }],
    planes_tarifa: [{ id: 'plan-1', studio_id: 'estudio-ficticio', nombre: 'Cuota ficticia', precio: 45, tipo: 'MENSUAL', periodicidad_meses: 1 }],
    suscripciones: [{ id: 'sus-1', studio_id: 'estudio-ficticio', socio_id: 'socia-1', plan_id: 'plan-1', estado: 'ACTIVA', fecha_fin: '2030-12-31', baja_al_vencer: false, stripe_subscription_id: null }],
    recibos: [],
  };
});

// ── Caso 1: el recibo del mes siguiente ya existe ───────────────────────────
const delMesSiguiente: [string, Fila][] = [
  ['hecho a mano con antelación, pendiente', {}],
  ['hecho a mano y ya cobrado', { estado: 'COBRADO' }],
  ['hecho a mano sin colgar de la cuota', { suscripcion_id: null }],
  ['hecho a mano y colgado de otra cuota', { suscripcion_id: 'sus-otra' }],
  ['sin fecha de vencimiento y sin colgar', { suscripcion_id: null, fecha_vencimiento: null }],
];
for (const [nombre, mas] of delMesSiguiente) {
  test(`caso 1 — ${nombre}: dos pasadas del cron y no se crea otro`, async () => {
    tablas.recibos.push(recibo(ALTA), recibo('rec-manual-enero', { fecha_vencimiento: '2030-12-05', ...mas }));
    const antes = ids();
    await cron();
    assert.deepEqual(ids(), antes, 'primera pasada');
    await cron();
    assert.deepEqual(ids(), antes, 'segunda pasada');
    assert.deepEqual(g.__avisos, []);
  });
}

// ── Caso 2: solo queda pendiente un alta real ───────────────────────────────
test('caso 2 — solo el alta real: una única renovación, sin cobro automático ni aviso, en dos pasadas', async () => {
  tablas.recibos.push(recibo(ALTA));
  await cron();
  assert.deepEqual(ids(), [ALTA, RENOVACION].sort(), 'primera pasada: nace una');
  assert.equal(tablas.recibos.find(r => r.id === RENOVACION)?.proximo_reintento, null);
  await cron();
  assert.deepEqual(ids(), [ALTA, RENOVACION].sort(), 'segunda pasada: sigue siendo una');
  assert.equal(tablas.recibos.find(r => r.id === RENOVACION)?.proximo_reintento, null, 'la adopción no la arma');
  assert.deepEqual(g.__avisos, []);
});

test('caso 2 — y tampoco se cobra sola después de marcar el alta como cobrada', async () => {
  tablas.recibos.push(recibo(ALTA));
  await cron();
  tablas.recibos.find(r => r.id === ALTA)!.estado = 'COBRADO';
  await cron();
  await cron();
  assert.equal(tablas.recibos.length, 2);
  assert.equal(tablas.recibos.find(r => r.id === RENOVACION)?.proximo_reintento, null);
});

for (const estado of ['ANULADO', 'DEVUELTO', 'FALLIDO']) {
  test(`caso 2 — la renovación queda ${estado} y el alta se cobra: dos pasadas y no nace otra`, async () => {
    tablas.recibos.push(recibo(ALTA));
    await cron();
    tablas.recibos.find(r => r.id === RENOVACION)!.estado = estado;
    tablas.recibos.find(r => r.id === ALTA)!.estado = 'COBRADO';
    await cron();
    await cron();
    assert.deepEqual(ids(), [ALTA, RENOVACION].sort());
  });
}

test('caso 2 — cuota parada meses: cobradas el alta y la renovación, no nace otra ese mismo mes', async () => {
  tablas.suscripciones[0].fecha_fin = '2030-10-31';
  tablas.recibos.push(recibo(ALTA, { fecha_vencimiento: '2030-10-01' }));
  await cron();
  tablas.recibos.forEach(r => { r.estado = 'COBRADO'; });
  tablas.suscripciones[0].fecha_fin = '2030-11-30';
  await cron();
  await cron();
  assert.deepEqual(ids(), [ALTA, RENOVACION].sort());
});

test('caso 2 — cuota parada meses, cobros marcados ya en el mes siguiente: tampoco nace otra', async () => {
  tablas.suscripciones[0].fecha_fin = '2030-10-31';
  tablas.recibos.push(recibo(ALTA, { fecha_vencimiento: '2030-10-01' }));
  await cron('2031-01-31T08:00:00.000Z');
  tablas.recibos.forEach(r => { r.estado = 'COBRADO'; });
  tablas.suscripciones[0].fecha_fin = '2030-11-30';
  await cron('2031-02-02T08:00:00.000Z');
  await cron('2031-02-03T08:00:00.000Z');
  assert.deepEqual(ids(), [ALTA, RENOVACION].sort());
});

test('caso 2 — cobrada y con la cuota ya al día, el mes siguiente renueva como siempre', async () => {
  tablas.recibos.push(recibo(ALTA));
  await cron();
  tablas.recibos.forEach(r => { r.estado = 'COBRADO'; });
  tablas.suscripciones[0].fecha_fin = '2031-01-31';
  await cron('2031-02-02T08:00:00.000Z');
  assert.deepEqual(ids(), [ALTA, RENOVACION, 'rec-renov-sus-1-2031-02'].sort());
});

test('caso 2 — una renovación de ese periodo creada por otro camino tampoco se programa para cobro', async () => {
  tablas.recibos.push(recibo(ALTA));
  await cron();
  tablas.recibos.find(r => r.id === RENOVACION)!.estado = 'ANULADO';
  tablas.recibos.push(recibo('rec-venc-navegador', { es_renovacion: true, fecha_vencimiento: '2030-12-31' }));
  await cron();
  await cron();
  assert.equal(tablas.recibos.find(r => r.id === 'rec-venc-navegador')?.proximo_reintento, null);
});

// ── Lo que no autoriza nada ─────────────────────────────────────────────────
test('un recibo antiguo, sin marca de origen, no autoriza la renovación', async () => {
  tablas.recibos.push(recibo('rec-antiguo-abc'));
  await cron();
  await cron();
  assert.deepEqual(ids(), ['rec-antiguo-abc']);
});

test('con el interruptor apagado, ni siquiera un alta real', async () => {
  delete process.env.RENOVACION_CON_ALTA_PENDIENTE;
  tablas.recibos.push(recibo(ALTA));
  await cron();
  await cron();
  assert.deepEqual(ids(), [ALTA]);
});

test('control: sin ningún recibo pendiente, el cron de siempre no cambia', async () => {
  tablas.recibos.push(recibo(ALTA, { estado: 'COBRADO' }));
  await cron();
  assert.deepEqual(ids(), [ALTA, 'rec-renov-sus-1-2031-01'].sort());
  assert.equal(tablas.recibos.find(r => r.id === 'rec-renov-sus-1-2031-01')?.proximo_reintento, '2031-01-02T08:00:00.000Z');
});

// ── La regla, en frío ───────────────────────────────────────────────────────
const r = (mas: Partial<ReciboDeLaSocia> = {}): ReciboDeLaSocia =>
  ({ id: ALTA, suscripcionId: 'sus-1', estado: 'PENDIENTE', esRenovacion: false, fechaVencimiento: '2030-12-01', ...mas });
test('la regla: origen, estado y fechas', () => {
  const FIN = '2030-12-31';
  assert.equal(soloDebeElAlta('sus-1', FIN, [r()]), true);
  assert.equal(soloDebeElAlta('sus-1', FIN, []), false);
  assert.equal(soloDebeElAlta('sus-1', null, [r()]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r({ id: idReciboDeAlta('sus-otra') })]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r({ estado: 'EN_CURSO' })]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r({ esRenovacion: true })]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r({ fechaVencimiento: null })]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r({ fechaVencimiento: '2031-01-01' })]), false);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r(), r({ id: 'x', estado: 'ANULADO' })]), false, 'una anulada DE LA CUOTA la decidió el estudio');
  assert.equal(soloDebeElAlta('sus-1', FIN, [r(), r({ id: 'x', suscripcionId: null, estado: 'ANULADO' })]), true);
  assert.equal(soloDebeElAlta('sus-1', FIN, [r(), r({ id: 'x', suscripcionId: 'vieja', estado: 'COBRADO', fechaVencimiento: '2030-06-01' })]), true);
});
