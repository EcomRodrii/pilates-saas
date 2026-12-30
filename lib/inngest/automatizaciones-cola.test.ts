// Automatizaciones por la cola: apagada no cambia nada; encendida solo se apartan los estudios de la
// lista, Inngest no recibe su id y el trabajo ejecuta los mismos pasos. Supabase e Inngest son dobles.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Paso } from '../cola/cola.ts';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia', SUPABASE_SERVICE_ROLE_KEY: 'ficticia',
});

let encolado: Record<string, unknown>[] = [];
let suspendido = false;
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.host, 'supabase.falso', 'nada sale fuera');
  const tabla = url.pathname.split('/').pop()!;
  if (tabla === 'cola_encolar') { encolado.push(JSON.parse(String(init.body))); return json(true); }
  const filas: Record<string, unknown[]> = {
    studios: [{ id: 'st-mio', nombre: 'Ficticio', suspendido_en: null }, { id: 'st-otro', nombre: 'Otro', suspendido_en: null }],
    automatizaciones: [{ studio_id: 'st-mio' }, { studio_id: 'st-otro' }],
  };
  // `maybeSingle` de un solo estudio.
  if (tabla === 'studios' && url.searchParams.get('select') === 'nombre,suspendido_en') {
    return json([{ nombre: 'Ficticio', suspendido_en: suspendido ? '2026-01-01' : null }]);
  }
  return json(filas[tabla] ?? []);
}) as typeof fetch;

const m = await import('./automatizaciones.ts');
type Funcion = { fn: (ctx: { step: unknown; event?: unknown }) => Promise<Record<string, unknown>> };
const despachar = (m.automatizacionesDispatcher as unknown as Funcion).fn;

function paso(memo: Record<string, unknown> = {}) {
  const ids: string[] = [], eventos: { name: string; data: { studioId?: string } }[] = [];
  return {
    ids, eventos, memo,
    async run<T>(id: string, fn: () => Promise<T>): Promise<T> {
      ids.push(id);
      if (!(id in memo)) memo[id] = await fn();
      return memo[id] as T;
    },
    async sendEvent(_id: string, e: unknown) { eventos.push(...[e].flat() as never[]); },
  };
}

beforeEach(() => {
  encolado = []; suspendido = false;
  delete process.env.COLA_AUTOMATIZACIONES; delete process.env.COLA_ESTUDIOS;
});

test('apagada, aunque haya lista: un evento por estudio y nada en la cola', async () => {
  process.env.COLA_ESTUDIOS = 'st-mio';
  const s = paso();
  await despachar({ step: s });
  assert.deepEqual(s.ids, ['list-studios-con-hora']);
  assert.deepEqual(s.eventos.map(e => e.data.studioId), ['st-mio', 'st-otro']);
  assert.deepEqual(encolado, []);
});

test('encendida sin lista: nadie cambia de vía', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  const s = paso();
  await despachar({ step: s });
  assert.equal(s.eventos.filter(e => e.name !== 'cola/tick').length, 2);
  assert.deepEqual(encolado, []);
});

test('encendida para un estudio: su id no llega a Inngest y el otro sigue igual', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  process.env.COLA_ESTUDIOS = ' st-mio ';
  const s = paso();
  const salida = await despachar({ step: s });
  assert.doesNotMatch(JSON.stringify([salida, s.memo, s.eventos]), /st-mio/);
  assert.deepEqual(s.eventos.filter(e => e.name !== 'cola/tick').map(e => e.data.studioId), ['st-otro']);
  assert.deepEqual(encolado, [{ p_tipo: 'automatizaciones', p_clave: 'st-mio', p_carga: { studioId: 'st-mio' } }]);
});

test('paridad: los mismos pasos, más la hora; repetido no ejecuta nada de nuevo', async () => {
  const porInngest = paso();
  await (m.procesarEstudioAutomatizaciones as unknown as Funcion).fn({
    step: porInngest, event: { data: { studioId: 'st-mio', studioNombre: 'Ficticio', nowISO: new Date().toISOString(), dry: false } },
  });
  const porCola = paso();
  await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio' }, porCola as unknown as Paso);
  assert.deepEqual(porCola.ids, ['inicio', ...porInngest.ids]);
  const repetido = paso({ ...porCola.memo });
  await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio' }, repetido as unknown as Paso);
  assert.deepEqual(repetido.memo, porCola.memo, 'misma hora, mismos ids de envío');
});

test('estudio suspendido mientras esperaba: no se hace nada', async () => {
  suspendido = true;
  const s = paso();
  assert.deepEqual(await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio' }, s as unknown as Paso), { omitido: 1 });
  assert.deepEqual(s.ids, []);
});

test('retomada al día siguiente: no envía con la fecha de ayer', async () => {
  const s = paso({ inicio: new Date(Date.now() - 20 * 3600_000).toISOString() });
  assert.deepEqual(await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio' }, s as unknown as Paso), { caducada: 1 });
  assert.deepEqual(s.ids, ['inicio']);
});

test('un lote no empieza al final de una invocación ya gastada', async () => {
  const { drenar } = await import('../cola/cola.ts');
  let reloj = 0;
  const hechos: string[] = [], soltados: unknown[] = [];
  const pendientes: Record<string, number> = { previo: 1, largo: 1 };
  const almacen = {
    reclamar: async (tipo: string) => pendientes[tipo]-- > 0 ? { id: tipo, tipo, carga: {}, pasos: {}, intentos: 1, ficha: 'f' } : null,
    guardarPaso: async () => true, completar: async () => true,
    soltar: async (id: string) => { soltados.push(id); return true; },
    proximoEnS: async () => 0, encolar: async () => true,
  };
  const flujo = (ms: number) => async (_c: unknown, p: Paso) => { await p.run('uno', async () => { hechos.push('paso'); reloj += ms; }); };
  await drenar(almacen, {
    previo: { concurrencia: 1, intentos: 1, ejecutar: flujo(40_000) },
    largo: { concurrencia: 1, intentos: 1, arranqueMaxMs: 30_000, ejecutar: flujo(0) },
  }, { ahora: () => reloj });
  assert.deepEqual([hechos.length, soltados], [1, ['largo']]);
});
