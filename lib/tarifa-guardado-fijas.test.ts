import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

// Por qué camino guarda el panel una tarifa. La protección de verdad está en la base
// (supabase/tests/tarifa-suelta-fijas.test.ts); aquí, que el cliente no guarde a medias ni dé por bueno lo que no lo es.
const { dbUpdatePlanTarifa } = await import('./supabase-data.ts');

let llamadas: { metodo: string; ruta: string; cuerpo: Record<string, unknown> | null }[] = [];
let actividades: string[] = [];
let patch: { estado: number; cuerpo: unknown };
let rpc: { estado: number; cuerpo: unknown };

mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const metodo = init?.method ?? 'GET';
  llamadas.push({ metodo, ruta: url.pathname, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
  const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'content-type': 'application/json' } });
  if (url.pathname.endsWith('/rpc/guardar_tarifa')) return json(rpc.cuerpo, rpc.estado);
  if (url.pathname.endsWith('/plan_tipos_clase')) return json(actividades.map(t => ({ tipo_clase_id: t, limite_semanal: null })));
  if (url.pathname.endsWith('/planes_tarifa') && metodo === 'PATCH') return json(patch.cuerpo, patch.estado);
  return json({ studio_id: 'studio' });
});

const porConfirmar = { guardado: false, reservas: 25, clientas: 5, politica: 'LIBERAR', huella: 'h1' };
beforeEach(() => {
  llamadas = []; actividades = [];
  patch = { estado: 200, cuerpo: [{ id: 'p' }] };
  rpc = { estado: 200, cuerpo: porConfirmar };
});
const escrituras = () => llamadas.filter(l => l.metodo !== 'GET').map(l => l.ruta.split('/').pop());

test('un cambio que no afecta a nadie se guarda como siempre', async () => {
  assert.deepEqual(await dbUpdatePlanTarifa('p', { precio: 10 }), { ok: true });
  assert.deepEqual(escrituras(), ['planes_tarifa']);
});

test('si la base lo rechaza (editor desactualizado), no insiste: devuelve lo que hay que confirmar', async () => {
  patch = { estado: 400, cuerpo: { message: 'CONFIRMAR_FIJAS' } };
  const r = await dbUpdatePlanTarifa('p', { plazaFijaConReparto: false });
  assert.ok(!r.ok && 'fijas' in r && r.fijas.reservas === 25);
  assert.deepEqual(escrituras(), ['planes_tarifa', 'guardar_tarifa']);
});

test('quitar una actividad va entero por el servidor, sin escribir nada antes', async () => {
  actividades = ['a', 'b'];
  const r = await dbUpdatePlanTarifa('p', { precio: 10, tiposClaseIds: ['a'] });
  assert.ok(!r.ok && 'fijas' in r);
  assert.deepEqual(escrituras(), ['guardar_tarifa']);
});

test('con la confirmación viaja la huella y el guardado completo', async () => {
  rpc = { estado: 200, cuerpo: { guardado: true } };
  assert.deepEqual(await dbUpdatePlanTarifa('p', { plazaFijaConReparto: false, tiposClaseIds: ['a'] }, 'h1'), { ok: true });
  const c = llamadas.at(-1)!.cuerpo!;
  assert.deepEqual([c.p_huella, c.p_cambios, c.p_tipos], ['h1', { plaza_fija_con_reparto: false }, [{ tipo_clase_id: 'a', limite_semanal: null }]]);
});

test('si el servidor no puede comprobarlo, no se da por guardado', async () => {
  for (const respuesta of [{ estado: 500, cuerpo: { message: 'x' } }, { estado: 200, cuerpo: [] }, { estado: 200, cuerpo: null }]) {
    rpc = respuesta;
    const r = await dbUpdatePlanTarifa('p', { plazaFijaConReparto: false }, 'h1');
    assert.ok(!r.ok && !('fijas' in r));
  }
});
