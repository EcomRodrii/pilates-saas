import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// La ruta de verdad sobre tablas de mentira que aplican los filtros que se le piden.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/auth-server': falso(`export const verificarSesionStaff = async () => globalThis.sesion;`),
  '@/lib/db/supabase-admin': falso(`export const getSupabaseAdmin = () => globalThis.admin;`),
  '@/lib/rate-limit': falso(`export const enforceRateLimit = async () => null;`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

type Fila = Record<string, unknown>;
let tablas: Record<string, Fila[]> = {};
let falla: string | null = null;
let escrituras = 0;

const valor = (f: Fila, k: string) => k.split('.').reduce<unknown>((o, p) => (o as Fila)?.[p], f);
function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = [];
  let cambio: Fila | null = null;
  let rango: [number, number] = [0, 999];
  const casan = () => (tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
  const resultado = () => {
    if (falla === tabla) return { data: null, error: { message: 'no' } };
    if (!cambio) return { data: casan().slice(rango[0], rango[1] + 1), error: null };
    const tocadas = casan(); escrituras++; tocadas.forEach(f => Object.assign(f, cambio));
    return { data: tocadas, error: null };
  };
  const q = {
    select: () => q,
    order: () => q,
    update(c: Fila) { cambio = c; return q; },
    range(a: number, b: number) { rango = [a, b]; return q; },
    eq(k: string, v: unknown) { filtros.push(f => valor(f, k) === v); return q; },
    in(k: string, v: unknown[]) { filtros.push(f => v.includes(valor(f, k))); return q; },
    like(k: string, v: string) { filtros.push(f => String(valor(f, k)).startsWith(v.replace('%', ''))); return q; },
    gt(k: string, v: string) { filtros.push(f => String(valor(f, k)) > v); return q; },
    not(k: string, _op: string, v: unknown) { filtros.push(f => valor(f, k) !== v); return q; },
    maybeSingle: async () => { const r = resultado(); return { ...r, data: r.data?.[0] ?? null }; },
    single: async () => { const r = resultado(); return { ...r, data: r.data?.[0] ?? null }; },
    then(ok: (r: unknown) => void) { ok(resultado()); },
  };
  return q;
}
Object.assign(globalThis, { admin: { from: (t: string) => consulta(t) }, sesion: null });

const { POST } = await import('../app/api/planes/apagar-clase-fija/route.ts');
const { NextRequest } = await import('next/server');

const reserva = (id: string, socio: string, estudio = 'mio'): Fila => ({
  id, studio_id: estudio, socio_id: socio, estado: 'CONFIRMADA',
  sesiones: { inicio: '2099-01-05T12:00:00Z', tipo_clase_id: 'reformer', cancelada: false },
});

beforeEach(() => {
  falla = null; escrituras = 0;
  Object.assign(globalThis, { sesion: { studioId: 'mio', rol: 'PROPIETARIO' } });
  tablas = {
    studios: [{ id: 'mio', plaza_fija_sin_cuota: 'LIBERAR' }],
    planes_tarifa: [{ id: 'mixta', studio_id: 'mio', tipo: 'MENSUAL', reparto_sesiones: [{ tipos: ['reformer'] }], plaza_fija_con_reparto: true },
      { id: 'libre', studio_id: 'mio', tipo: 'MENSUAL', reparto_sesiones: null, plaza_fija_con_reparto: false }],
    plan_tipos_clase: [],
    suscripciones: ['ana', 'bea'].map(s => ({ id: `s-${s}`, studio_id: 'mio', socio_id: s, plan_id: 'mixta', estado: 'ACTIVA' })),
    reservas: [reserva('res-pf-1', 'ana'), reserva('res-pf-2', 'ana'), reserva('res-pf-3', 'bea'), reserva('res-4', 'bea'), reserva('res-pf-9', 'ana', 'ajeno')],
  };
});

async function pedir(cuerpo: Fila) {
  const r = await POST(new NextRequest('http://t.test/api/planes/apagar-clase-fija', { method: 'POST', body: JSON.stringify(cuerpo) }));
  return { estado: r.status, d: await r.json() as Record<string, unknown> };
}
const encendida = () => tablas.planes_tarifa[0].plaza_fija_con_reparto;

test('sin sesión o sin permiso de dinero no se cuenta ni se toca nada', async () => {
  Object.assign(globalThis, { sesion: null });
  assert.equal((await pedir({ planId: 'mixta' })).estado, 401);
  for (const rol of ['INSTRUCTOR', 'MANAGER']) {
    Object.assign(globalThis, { sesion: { studioId: 'mio', rol } });
    assert.equal((await pedir({ planId: 'mixta' })).estado, 403);
  }
  assert.equal(escrituras, 0);
});

test('contar no guarda: reservas y clientas de este estudio, solo clases fijas', async () => {
  const { estado, d } = await pedir({ planId: 'mixta' });
  assert.equal(estado, 200);
  assert.deepEqual([d.reservas, d.clientas, d.politica, d.confirmada], [3, 2, 'LIBERAR', false]);
  assert.deepEqual([encendida(), escrituras], [true, 0]);
});

test('con lo confirmado sin cambios se da el visto bueno, sin escribir: guarda el editor', async () => {
  const { d } = await pedir({ planId: 'mixta' });
  assert.equal((await pedir({ planId: 'mixta', huella: d.huella })).d.confirmada, true);
  assert.deepEqual([encendida(), escrituras], [true, 0]);
});

test('si cambia lo que les pasaría (la política del estudio), hay que volver a confirmar', async () => {
  tablas.studios[0].plaza_fija_sin_cuota = 'MANTENER';
  const { d } = await pedir({ planId: 'mixta' });
  tablas.studios[0].plaza_fija_sin_cuota = 'LIBERAR';
  assert.equal((await pedir({ planId: 'mixta', huella: d.huella })).estado, 409);
});

test('si las reservas cambian entre medias (aunque sean las mismas en número), no se guarda', async () => {
  const { d } = await pedir({ planId: 'mixta' });
  tablas.reservas[0] = reserva('res-pf-nueva', 'ana');
  const r = await pedir({ planId: 'mixta', huella: d.huella });
  assert.deepEqual([r.estado, r.d.cambiado, r.d.reservas], [409, true, 3]);
  assert.deepEqual([encendida(), escrituras], [true, 0]);
});

for (const tabla of ['planes_tarifa', 'studios', 'suscripciones', 'reservas', 'plan_tipos_clase'])
  test(`si falla la lectura de ${tabla}, no se guarda ni con huella`, async () => {
    falla = tabla;
    const r = await pedir({ planId: 'mixta', huella: 'x' });
    assert.equal(r.estado, 503);
    assert.equal(r.d.reservas, undefined);
    assert.deepEqual([encendida(), escrituras], [true, 0]);
  });

test('cuenta más de una página de reservas', async () => {
  tablas.reservas = Array.from({ length: 1203 }, (_, i) => reserva(`res-pf-${i}`, 'ana'));
  assert.equal((await pedir({ planId: 'mixta' })).d.reservas, 1203);
});

test('quien además tiene una cuota que cubre la clase no pierde nada', async () => {
  tablas.suscripciones.push({ id: 's-ana-libre', studio_id: 'mio', socio_id: 'ana', plan_id: 'libre', estado: 'ACTIVA' });
  const { d } = await pedir({ planId: 'mixta' });
  assert.deepEqual([d.reservas, d.clientas], [1, 1]);
});

test('la tarifa de otro estudio no existe', async () => {
  Object.assign(globalThis, { sesion: { studioId: 'ajeno', rol: 'PROPIETARIO' } });
  assert.equal((await pedir({ planId: 'mixta', huella: 'x' })).estado, 404);
  assert.equal(encendida(), true);
});
