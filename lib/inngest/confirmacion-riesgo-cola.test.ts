// Lote de reservas por la cola: apagado no toca nada; encendido no manda datos a
// Inngest; mismos pasos y mismos correos que hoy, y repetir no duplica el correo.
// Supabase, Resend e Inngest son dobles sobre `fetch`: nada sale.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Paso } from '../cola/cola.ts';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia',
  SUPABASE_SERVICE_ROLE_KEY: 'ficticia', RESEND_API_KEY: 're_ficticia', SUSTITUCION_TOKEN_SECRET: 'secreto-ficticio',
});
delete process.env.COLA_CONFIRMACION;

const enUnasHoras = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
let correos: { clave: string | null }[] = [];
let rpcs: { fn: string; args: Record<string, unknown> }[] = [];
let recordada = false;
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });

globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.host !== 'supabase.falso') {
    correos.push({ clave: new Headers(init.headers).get('idempotency-key') });
    return json({ id: 'correo' });
  }
  const tabla = url.pathname.split('/').pop()!;
  if (url.pathname.includes('/rpc/')) { rpcs.push({ fn: tabla, args: JSON.parse(String(init.body ?? '{}')) }); return json(true); }
  if (init.method === 'PATCH') {
    // El compare-and-set: solo la primera vez hay fila que marcar.
    const filas = recordada ? [] : [{ id: 'r1' }];
    recordada = true;
    return json(filas);
  }
  const filas: Record<string, unknown[]> = {
    studios: [{ id: 'st', nombre: 'Estudio ficticio' }],
    sesiones: [{ id: 'c1', inicio: enUnasHoras(12), tipo_clase_id: null }],
    reservas: [{ id: 'r1', studio_id: 'st', socio_id: 's1', sesion_id: 'c1' }],
    socios: [{ nombre: 'Alumna ficticia', email: 'ficticia@example.test' }],
  };
  return json(filas[tabla] ?? []);
}) as typeof fetch;

const m = await import('./confirmacion-riesgo.ts');
type Funcion = { fn: (ctx: { step: unknown }) => Promise<unknown> };
const corte = (m.confirmacionRiesgoCorteDispatcher as unknown as Funcion).fn;
const aviso = (m.confirmacionRiesgoAskDispatcher as unknown as Funcion).fn;

function paso(memo: Record<string, unknown> = {}) {
  const ids: string[] = [], eventos: unknown[] = [];
  const step = {
    ids, eventos, memo,
    async run<T>(id: string, fn: () => Promise<T>): Promise<T> {
      ids.push(id);
      if (!(id in memo)) memo[id] = await fn();
      return memo[id] as T;
    },
    async sendEvent(_id: string, e: unknown) { eventos.push(e); },
  };
  return step;
}
const cola = () => m.manejadoresConfirmacion[m.COLA_CONFIRMACION_CORTE];
const carga = () => ({ studioId: 'st', nowISO: new Date().toISOString() });

beforeEach(() => { correos = []; rpcs = []; recordada = false; delete process.env.COLA_CONFIRMACION; });

test('apagada: el corte de siempre, sin tocar la cola', async () => {
  const s = paso();
  await corte({ step: s });
  assert.deepEqual(s.ids, ['lecturas', 'recordar-r1']);
  assert.deepEqual([correos.length, rpcs.length, s.eventos.length], [1, 0, 0]);
});

test('paridad: por la cola, los mismos pasos y los mismos correos', async () => {
  const s = paso();
  await cola().ejecutar(carga(), s as unknown as Paso);
  assert.deepEqual(s.ids, ['lecturas', 'recordar-r1']);
  assert.equal(correos.length, 1);
});

test('repetir sin memoria (caída antes de guardar) no manda un segundo recordatorio', async () => {
  await cola().ejecutar(carga(), paso() as unknown as Paso);
  await cola().ejecutar(carga(), paso() as unknown as Paso);
  assert.equal(correos.length, 1);
});

test('el aviso de plaza liberada repetido lleva siempre la misma clave de idempotencia', async () => {
  const lecturas = { nowISO: 'x', studioIds: ['st'], paraRecordar: [], pendientes: [{ id: 'r1', studio_id: 'st', socio_id: 's1', sesion_id: 'c1' }] };
  for (let i = 0; i < 2; i++) await cola().ejecutar(carga(), paso({ lecturas, 'liberar-r1': { liberada: true } }) as unknown as Paso);
  assert.deepEqual(correos.map(c => c.clave), ['confirmacion-liberada/r1', 'confirmacion-liberada/r1']);
});

test('encendida: se encola por estudio e Inngest solo recibe números y despertadores vacíos', async () => {
  process.env.COLA_CONFIRMACION = 'on';
  for (const [fn, tipo] of [[corte, m.COLA_CONFIRMACION_CORTE], [aviso, m.COLA_CONFIRMACION_ASK]] as const) {
    rpcs = [];
    const s = paso();
    const salida = await fn({ step: s });
    assert.deepEqual(correos, []);
    assert.doesNotMatch(JSON.stringify([salida, s.memo, s.eventos, s.ids]), /"st"|s1|r1|c1/);
    for (const e of (s.eventos.flat() as { name: string; data: unknown }[])) assert.deepEqual(e, { name: 'cola/tick', data: {} });
    // El aviso solo encola con reservas en su ventana (20-30 h); estas clases están a 12 h.
    if (tipo === m.COLA_CONFIRMACION_CORTE) {
      assert.deepEqual(rpcs.map(r => [r.fn, r.args.p_tipo, r.args.p_clave]), [['cola_encolar', tipo, 'st']]);
    } else assert.deepEqual(rpcs, []);
  }
});

test('una tarea que quedó parada trabaja con lo de ahora, no se descarta', async () => {
  const s = paso();
  await cola().ejecutar({ studioId: 'st', nowISO: enUnasHoras(-9) }, s as unknown as Paso);
  assert.deepEqual([s.ids, correos.length], [['lecturas', 'recordar-r1'], 1]);
});

test('retomada con la clase empezada: no cancela, pero avisa de lo ya liberado', async () => {
  const fila = (id: string) => ({ id, studio_id: 'st', socio_id: 's1', sesion_id: 'c1', sesionInicio: enUnasHoras(-1) });
  const lecturas = { nowISO: 'x', studioIds: ['st'], paraRecordar: [], pendientes: [fila('r1'), fila('r2')] };
  await cola().ejecutar(carga(), paso({ lecturas, 'liberar-r1': { liberada: true } }) as unknown as Paso);
  assert.deepEqual(correos.map(c => c.clave), ['confirmacion-liberada/r1']);
  assert.deepEqual(rpcs, []);
});
