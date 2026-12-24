// La ruta real `POST /api/suscripciones/import` con la base de datos y el acceso simulados en `fetch`: qué filas se
// insertan de verdad, con qué estado y con qué saldo. No sale ni una petición a la red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hoyEnEstudio } from '../utils.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@example.com', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

type Fila = Record<string, unknown>;
const PLANES = [
  { id: 'bono-10', nombre: 'Bono 10', tipo: 'BONO', sesiones: 10, validez_dias: 60 },
  { id: 'mensual', nombre: 'Mensual', tipo: 'MENSUAL', sesiones: null, validez_dias: null },
];
const existentes: Fila[] = [];
const insertadas: Fila[] = [];
const otrasEscrituras: string[] = [];

const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

function leer(tabla: string, q: URLSearchParams): unknown[] {
  switch (tabla) {
    case 'studios': return q.get('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba', slug: 'estudio-de-prueba' }];
    case 'socios': return Array.from({ length: 60 }, (_, i) => ({ id: `socia-${i}`, email: `socia${i}@example.com` }));
    case 'planes_tarifa': return PLANES;
    case 'suscripciones': return existentes;
    default: return [];
  }
}

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.hostname, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname, `petición no prevista a ${url.hostname}`);
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@example.com', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/rest/v1/rpc/')) return responder([]);
  const tabla = url.pathname.replace('/rest/v1/', '');
  const metodo = (init.method ?? 'GET').toUpperCase();
  if (metodo === 'POST' && tabla === 'suscripciones') {
    insertadas.push(...(JSON.parse(String(init.body)) as Fila[]));
    return responder(null, 201);
  }
  if (metodo !== 'GET' && metodo !== 'HEAD') otrasEscrituras.push(`${metodo} ${tabla}`);
  return responder(leer(tabla, url.searchParams));
}) as typeof fetch;

type Respuesta = { importadas: number; duplicadas: number; caducadas: number; errores: { fila: number; email: string; motivo: string }[] };

async function importar(rows: Fila[]): Promise<Respuesta> {
  insertadas.length = 0;
  otrasEscrituras.length = 0;
  const { POST } = await import('@/app/api/suscripciones/import/route');
  const { NextRequest } = await import('next/server');
  const r = await POST(new NextRequest('http://localhost/api/suscripciones/import', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rows }),
  }));
  const cuerpo = (await r.json()) as Respuesta;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.deepEqual(otrasEscrituras, [], 'solo se insertan filas nuevas: lo que ya había no se toca');
  return cuerpo;
}
const hoy = hoyEnEstudio();
const fila = (i: number, estado: unknown, extra: Fila = {}): Fila => ({ email: `socia${i}@example.com`, plan: 'Bono 10', sesiones: null, fechaInicio: hoy, fechaFin: null, estado, ...extra });
const deQuien = (i: number) => insertadas.find((f) => f.socio_id === `socia-${i}`);

test('⚠️ un estado que no se entiende no inserta nada, y las filas buenas entran', async () => {
  const malos = ['Inactiva', 'Inactive', 'Impagada', 'Past due', 'Pendiente', 'Pendiente de activar', 'No activa', 'No', '0', '?', '-', 'Sí', 'Activa hasta marzo', 'otra cosa', 0, true];
  const r = await importar([...malos.map((e, i) => fila(i, e)), fila(50, 'Activa'), fila(51, null)]);
  assert.deepEqual(insertadas.map((f) => f.socio_id), ['socia-50', 'socia-51']);
  assert.equal(r.importadas, 2);
  assert.deepEqual(r.errores.map((e) => e.fila), malos.map((_, i) => i + 1));
  r.errores.forEach((e, i) => assert.ok(e.motivo.includes(`el estado «${malos[i]}»`), e.motivo));
});

test('⚠️ un bono terminado, cancelado o caducado no entra activo ni recibe el saldo de la tarifa', async () => {
  const casos: [string, string][] = [
    ['Vencida', 'EXPIRADA'], ['VENCIDO', 'EXPIRADA'], ['Finalizada', 'EXPIRADA'], ['Terminado', 'EXPIRADA'], ['Agotado', 'EXPIRADA'],
    ['Completed', 'EXPIRADA'], ['Caducada', 'EXPIRADA'], ['Expired', 'EXPIRADA'], ['Baja', 'CANCELADA'], ['Anulado', 'CANCELADA'], ['Cancelled', 'CANCELADA'],
  ];
  const r = await importar(casos.map(([e], i) => fila(i, e)));
  assert.deepEqual(r.errores, []);
  casos.forEach(([texto, estado], i) => assert.deepEqual([deQuien(i)?.estado, deQuien(i)?.sesiones_restantes], [estado, null], texto));
});

test('el saldo que sí trae el archivo se conserva como historial, sin reactivar nada', async () => {
  await importar([fila(0, 'Vencida', { sesiones: 3 }), fila(1, 'Cancelada', { sesiones: 4 })]);
  assert.deepEqual([deQuien(0)?.estado, deQuien(0)?.sesiones_restantes], ['EXPIRADA', 3]);
  assert.deepEqual([deQuien(1)?.estado, deQuien(1)?.sesiones_restantes], ['CANCELADA', 4]);
});

test('⚠️ lo congelado entra en pausa; si no dice con qué se reanudaría, no entra', async () => {
  const r = await importar([
    fila(0, 'Congelada', { sesiones: 4 }), fila(1, 'Frozen'), fila(2, 'Suspendida', { sesiones: 0 }),
    fila(3, 'Congelada', { plan: 'Mensual', fechaFin: '2027-01-31' }), fila(4, 'Paused', { plan: 'Mensual' }),
  ]);
  assert.deepEqual(insertadas.map((f) => [f.socio_id, f.estado, f.sesiones_restantes, f.fecha_fin !== null]), [
    ['socia-0', 'PAUSADA', 4, true], ['socia-2', 'PAUSADA', 0, true], ['socia-3', 'PAUSADA', null, true],
  ]);
  assert.deepEqual(r.errores.map((e) => e.fila), [2, 5]);
  assert.match(r.errores[0].motivo, /cuántas sesiones le quedan/);
  assert.match(r.errores[1].motivo, /hasta cuándo está pagada/);
});

test('⚠️ en pausa con la fecha de fin ya pasada: se pide la buena, porque al reanudarla nacería vencida', async () => {
  const r = await importar([
    fila(0, 'Congelada', { plan: 'Mensual', fechaInicio: '2025-01-01', fechaFin: '2025-02-01' }),
    fila(1, 'Pausada', { sesiones: 4, fechaInicio: '2020-01-10' }), fila(2, 'Pausada', { sesiones: 4, fechaFin: hoy }),
  ]);
  assert.deepEqual(insertadas.map((f) => [f.socio_id, f.estado]), [['socia-2', 'PAUSADA']]);
  assert.deepEqual(r.errores.map((e) => e.fila), [1, 2]);
  assert.match(r.errores[0].motivo, /su fecha de fin ya pasó \(01\/02\/2025\)/);
});

test('⚠️ sin fecha de inicio, un bono terminado de la misma tarifa no tapa al que sigue activo', async () => {
  const r = await importar([
    fila(0, 'Vencida', { sesiones: 0, fechaInicio: null }), fila(0, 'Vencida', { sesiones: 0, fechaInicio: null }), fila(0, 'Activa', { sesiones: 7, fechaInicio: null }),
  ]);
  assert.deepEqual(insertadas.map((f) => [f.estado, f.sesiones_restantes]), [['EXPIRADA', 0], ['ACTIVA', 7]]);
  assert.equal(r.duplicadas, 1);
});

const enOrden = (a: Fila, b: Fila) => [[a, b], [b, a]];
const quedan = () => insertadas.map((f) => `${f.estado}/${f.sesiones_restantes}`).sort();

test('⚠️ el activo y el histórico de la misma tarifa entran los dos, venga cual venga primero', async () => {
  for (const [vivo, viejo] of [
    [fila(0, 'Activa', { sesiones: 7 }), fila(0, 'Vencida', { fechaInicio: '2025-02-01', fechaFin: '2025-04-01' })],
    [fila(0, 'Activa', { sesiones: 7, fechaInicio: null }), fila(0, 'Vencida', { fechaInicio: null })],
    [fila(0, null, { sesiones: 7 }), fila(0, 'Baja', { fechaInicio: '2025-02-01' })],
  ]) for (const filas of enOrden(vivo, viejo)) {
    const r = await importar(filas);
    assert.deepEqual([quedan().length, quedan()[0], r.duplicadas, r.errores.length], [2, 'ACTIVA/7', 0, 0], JSON.stringify(filas));
    assert.match(quedan()[1], /^(EXPIRADA|CANCELADA)\/null$/);
    // Y al volver a subir el mismo archivo no entra nada.
    existentes.push(...insertadas);
    const otra = await importar(filas);
    existentes.length = 0;
    assert.deepEqual([otra.importadas, otra.duplicadas], [0, 2]);
  }
});

test('⚠️ el mismo bono con la misma fecha de inicio, activo en una fila y terminado en otra: no entra dos veces, y se avisa', async () => {
  for (const filas of enOrden(fila(0, 'Vencida', { sesiones: 0 }), fila(0, 'Activa', { sesiones: 7 }))) {
    const r = await importar(filas);
    assert.deepEqual([insertadas.length, r.duplicadas, r.errores.map((e) => e.fila)], [1, 0, [2]]);
    assert.match(r.errores[0].motivo, /una dice que sigue activo y la otra que no/);
    assert.equal(insertadas[0].estado, filas[0].estado === 'Activa' ? 'ACTIVA' : 'EXPIRADA');
  }
});

test('⚠️ dos activos de la misma tarifa con fechas distintas: solo entra uno', async () => {
  for (const filas of enOrden(fila(0, 'Activa', { sesiones: 7 }), fila(0, 'Activa', { sesiones: 4, fechaInicio: '2098-12-01' }))) {
    const r = await importar(filas);
    assert.deepEqual([insertadas.length, insertadas[0].estado, r.duplicadas], [1, 'ACTIVA', 1]);
  }
});

test('la misma fila repetida en el archivo entra una sola vez, activa o terminada', async () => {
  for (const f of [fila(0, 'Activa', { sesiones: 7 }), fila(0, 'Activa', { fechaInicio: null }), fila(0, 'Vencida'), fila(0, 'Baja', { fechaInicio: null })]) {
    const r = await importar([f, f]);
    assert.deepEqual([insertadas.length, r.duplicadas, r.errores], [1, 1, []]);
  }
});

test('sin estado en el archivo: activa con su bono, o caducada si su fecha ya pasó', async () => {
  const r = await importar([fila(0, null), fila(1, ''), fila(2, '  '), fila(3, undefined), fila(4, null, { fechaInicio: '2020-01-10' })]);
  assert.deepEqual(r.errores, []);
  for (const i of [0, 1, 2, 3]) assert.deepEqual([deQuien(i)?.estado, deQuien(i)?.sesiones_restantes], ['ACTIVA', 10]);
  assert.deepEqual([deQuien(4)?.estado, deQuien(4)?.sesiones_restantes], ['EXPIRADA', null]);
});

test('«Activa» con la fecha de fin pasada tampoco revive', async () => {
  await importar([fila(0, 'Activa', { fechaInicio: '2020-01-10', fechaFin: '2020-03-10' })]);
  assert.deepEqual([deQuien(0)?.estado, deQuien(0)?.sesiones_restantes], ['EXPIRADA', null]);
});

test('lo que ya existe se queda como está: volver a subir el archivo no lo duplica ni lo cambia', async () => {
  existentes.push(
    { socio_id: 'socia-0', plan_id: 'bono-10', estado: 'CANCELADA', fecha_inicio: hoy },
    { socio_id: 'socia-1', plan_id: 'bono-10', estado: 'ACTIVA', fecha_inicio: '2020-01-10' },
  );
  const r = await importar([fila(0, 'Activa'), fila(1, 'Vencida')]);
  existentes.length = 0;
  assert.deepEqual([r.importadas, r.duplicadas, insertadas.length], [0, 2, 0]);
});
