// Automatizaciones por la cola: apagada no cambia nada; encendida solo se apartan los estudios de la
// lista, Inngest no recibe su id y el trabajo ejecuta los mismos pasos. Supabase e Inngest son dobles.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Paso } from '../cola/cola.ts';
import { hoyEnEstudio } from '../utils.ts';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia', SUPABASE_SERVICE_ROLE_KEY: 'ficticia',
});

let encolado: Record<string, unknown>[] = [];
let suspendido = false;
let filasCola: { clave: string }[] = [];
let logsHoy: unknown[] = [];
let consultaLogs = '';
const hoy = hoyEnEstudio(new Date());
const ayer = hoyEnEstudio(new Date(Date.now() - 86_400_000));
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.host, 'supabase.falso', 'nada sale fuera');
  const tabla = url.pathname.split('/').pop()!;
  // Como la base: la clave del día no se repite nunca.
  if (tabla === 'cola_encolar_dia') {
    const p = JSON.parse(String(init.body));
    if (filasCola.some(f => f.clave === p.p_clave)) return json(false);
    filasCola.push({ clave: p.p_clave }); encolado.push(p); return json(true);
  }
  if (tabla === 'cola_tareas') return json(filasCola);
  if (tabla === 'automation_logs') {
    consultaLogs = url.search;
    // Filtra por hora como la base.
    const [desde, hasta] = url.searchParams.getAll('ejecutado_en').map(v => Date.parse(v.slice(v.indexOf('.') + 1)));
    return json((logsHoy as { ejecutado_en: string }[]).filter(l => Date.parse(l.ejecutado_en) >= desde && Date.parse(l.ejecutado_en) < hasta));
  }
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
  encolado = []; suspendido = false; filasCola = []; logsHoy = [];
  delete process.env.COLA_AUTOMATIZACIONES; delete process.env.COLA_ESTUDIOS;
});

test('apagada, aunque haya lista: un evento por estudio y nada en la cola', async () => {
  process.env.COLA_ESTUDIOS = `st-mio@${ayer}`;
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
  process.env.COLA_ESTUDIOS = ` st-mio@${hoy} `;
  const s = paso();
  const salida = await despachar({ step: s });
  assert.doesNotMatch(JSON.stringify([salida, s.memo, s.eventos]), /st-mio/);
  assert.deepEqual(s.eventos.filter(e => e.name !== 'cola/tick').map(e => e.data.studioId), ['st-otro']);
  assert.deepEqual(encolado, [{ p_tipo: 'automatizaciones', p_clave: `st-mio@${hoy}`, p_carga: { studioId: 'st-mio', dia: hoy } }]);
});

test('paridad: los mismos pasos, más la hora; repetido no ejecuta nada de nuevo', async () => {
  const porInngest = paso();
  await (m.procesarEstudioAutomatizaciones as unknown as Funcion).fn({
    step: porInngest, event: { data: { studioId: 'st-mio', studioNombre: 'Ficticio', nowISO: new Date().toISOString(), dry: false } },
  });
  const porCola = paso();
  await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio', dia: hoy }, porCola as unknown as Paso);
  assert.deepEqual(porCola.ids, ['inicio', ...porInngest.ids]);
  const repetido = paso({ ...porCola.memo });
  await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio', dia: hoy }, repetido as unknown as Paso);
  assert.deepEqual(repetido.memo, porCola.memo, 'misma hora, mismos ids de envío');
});

test('estudio suspendido mientras esperaba: no se hace nada', async () => {
  suspendido = true;
  const s = paso();
  assert.deepEqual(await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio', dia: hoy }, s as unknown as Paso), { omitido: 1 });
  assert.deepEqual(s.ids, []);
});

test('tarea de un día pasado: se cierra sin enviar', async () => {
  const s = paso();
  assert.deepEqual(await m.manejadorAutomatizaciones.ejecutar({ studioId: 'st-mio', dia: ayer }, s as unknown as Paso), { caducada: 1 });
  assert.deepEqual(s.ids, []);
});

test('apagada: misma salida y ninguna consulta a la cola', async () => {
  const s = paso();
  const salida = await despachar({ step: s });
  assert.deepEqual(Object.keys(salida), ['estudios', 'ejecutadoEn']);
  assert.equal(await m.encolarAutomatizacionesDelDia(), 0);
  assert.deepEqual([encolado, s.eventos.filter(e => e.name === 'cola/tick')], [[], []]);
});

test('sin fecha o con comodín no entra nadie; antes de su primer día, tampoco', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  for (const lista of ['*', '*@2020-01-01', 'st-mio', 'st-mio@2999-01-01']) {
    process.env.COLA_ESTUDIOS = lista;
    const s = paso();
    await despachar({ step: s });
    assert.equal(s.eventos.filter(e => e.name !== 'cola/tick').length, 2, lista);
  }
  assert.deepEqual(encolado, []);
});

test('si el encolado falla, el siguiente intento del día lo crea, y no lo crea dos veces', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  process.env.COLA_ESTUDIOS = `st-mio@${ayer}`;
  const s = paso();
  const run = s.run.bind(s);
  s.run = (async (id: string, fn: () => Promise<unknown>) => {
    if (id === 'encolar-automatizaciones') throw new Error('cola_no_disponible');
    return run(id, fn);
  }) as typeof s.run;
  await assert.rejects(despachar({ step: s }), /cola_no_disponible/);
  assert.equal(await m.encolarAutomatizacionesDelDia(), 1);
  assert.equal(await m.encolarAutomatizacionesDelDia(), 0);
});

test('con la pasada automática de hoy ya hecha no se repite, ni el primer día ni al volver a `on`', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  logsHoy = [{ ejecutado_en: `${hoy}T07:00:12Z` }];
  for (const desde of [hoy, ayer]) {
    process.env.COLA_ESTUDIOS = `st-mio@${desde}`;
    assert.equal(await m.encolarAutomatizacionesDelDia(), 0, desde);
  }
  assert.match(consultaLogs, /ejecutado_en=gte\.[^&]*T07%3A00.*ejecutado_en=lt\.[^&]*T07%3A15/);
});

test('drenar: quien tiene tarea de hoy no corre además en Inngest, y no se crean nuevas', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'drenar';
  filasCola = [{ clave: `st-mio@${hoy}` }];
  const s = paso();
  await despachar({ step: s });
  assert.deepEqual(s.eventos.filter(e => e.name !== 'cola/tick').map(e => e.data.studioId), ['st-otro']);
  await m.encolarAutomatizacionesDelDia();
  assert.deepEqual(encolado, []);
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

// Solo mira si quedó algo guardado (una retención soltada); si la base no responde, sigue apagada.
test('apagada, la ruta del cron no encola ni envía nada', async () => {
  process.env.SUPABASE_CRON_SECRET = 'secreto-ficticio';
  process.env.COLA_ESTUDIOS = `st-mio@${ayer}`;
  const { NextRequest } = await import('next/server');
  const { POST } = await import('../../app/api/cron/cola-automatizaciones/route.ts');
  const antes = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('no debía salir nada'); }) as typeof fetch;
  try {
    const res = await POST(new NextRequest('http://x/api', { method: 'POST', headers: { authorization: 'Bearer secreto-ficticio' } }));
    assert.deepEqual([res.status, await res.json()], [200, { modo: 'off' }]);
  } finally { globalThis.fetch = antes; }
});

// El cron propuesto de valoraciones es el de hoy más las dos condiciones de la cola, y nada más.
test('cron propuesto de valoraciones: sin la cola, la misma condición que la migración vigente', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const raiz = new URL('../../', import.meta.url);
  const limpio = (s: string) => s.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();
  const condicion = (s: string) => limpio(s).match(/where (public\.cola_hay_lista.*?or )?(exists \( select 1 from public\.sesiones s .*?\)) ?;/)![2];
  const vigente = readdirSync(new URL('supabase/migrations/', raiz)).sort()
    .map(f => readFileSync(new URL(`supabase/migrations/${f}`, raiz), 'utf8'))
    .filter(s => /'valoraciones-pedir'/.test(s) && /from public\.sesiones s/.test(s)).at(-1)!;
  const propuesto = readFileSync(new URL('docs/sql-propuesto/cola-tareas-cron.sql', raiz), 'utf8');
  assert.equal(condicion(propuesto), condicion(vigente));
});

test('ventana de la pasada automática: 07:00 dentro, 06:59 y 07:15 fuera', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  process.env.COLA_ESTUDIOS = `st-mio@${ayer}`;
  for (const [hora, creadas] of [['06:59:59', 1], ['07:00:00', 0], ['07:14:59', 0], ['07:15:00', 1]] as const) {
    filasCola = [];
    logsHoy = [{ ejecutado_en: `${hoy}T${hora}Z` }];
    assert.equal(await m.encolarAutomatizacionesDelDia(), creadas, hora);
  }
});

test('si el encolado falla, el despachador despierta igualmente la cola y falla después', async () => {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  const s = paso();
  const run = s.run.bind(s);
  s.run = (async (id: string, fn: () => Promise<unknown>) => {
    if (id === 'encolar-automatizaciones') throw new Error('cola_no_disponible');
    return run(id, fn);
  }) as typeof s.run;
  await assert.rejects(despachar({ step: s }), /cola_no_disponible/);
  assert.ok(s.eventos.some(e => e.name === 'cola/tick'));
});
