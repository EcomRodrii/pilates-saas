import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { construirEstadoEstudio, type ConteosEstudio } from '../estado-estudio.ts';

type Sesion = { studioId: string; userId: string; rol: 'PROPIETARIO' | 'INSTRUCTOR' };
type Consulta = { studioId: string; userId: string; rol: string; ahora: Date };
const cliente = Object.freeze({ fixture: 'admin-local-double' });
const llamadas: { auth: Request[]; admin: number; consultas: Consulta[] } = { auth: [], admin: 0, consultas: [] };
let sesion: Sesion | null = null;
let conteos: ConteosEstudio = {};
let errorAuth: Error | undefined;
let errorAdmin: Error | undefined;
let errorLectura: Error | undefined;
let autenticar: ((req: Request) => Promise<Sesion | null>) | undefined;
let leer: ((args: Consulta) => Promise<ConteosEstudio>) | undefined;

// Solo se doblan las fronteras de auth y BD: GET, wrapper, DTO y NextResponse son reales.
Object.assign(globalThis, { __flightEstadoRuta: {
  async auth(req: Request) {
    llamadas.auth.push(req);
    if (errorAuth) throw errorAuth;
    return autenticar ? autenticar(req) : sesion;
  },
  admin() { llamadas.admin++; if (errorAdmin) throw errorAdmin; return cliente; },
  async contar(actual: unknown, args: Consulta) {
    assert.equal(actual, cliente); llamadas.consultas.push(args);
    if (errorLectura) throw errorLectura;
    return leer ? leer(args) : conteos;
  },
} });
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const dobles: Record<string, string> = {
  '@/lib/auth-server': virtual('export const verificarSesionStaff = req => globalThis.__flightEstadoRuta.auth(req);'),
  '@/lib/db/supabase-admin': virtual('export const requireSupabaseAdmin = () => globalThis.__flightEstadoRuta.admin();'),
  '@/lib/estado-estudio-servidor': virtual('export const contarConteosEstudio = (c, a) => globalThis.__flightEstadoRuta.contar(c, a);'),
};
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('@sentry/') || specifier.includes('/flight/operacion')) {
    throw new Error('Flight apagado no debe cargar SDK ni fábrica');
  }
  return dobles[specifier] ? { url: dobles[specifier], shortCircuit: true } : next(specifier, context);
} });
mock.method(globalThis, 'fetch', async () => { throw new Error('No se permite red en esta prueba sintética'); });
const { GET } = await import('../../app/api/estado-estudio/route.ts');
const { NextRequest, NextResponse } = await import('next/server');

beforeEach(() => {
  sesion = { studioId: 'studio-a', userId: 'staff-a', rol: 'PROPIETARIO' };
  conteos = { reservasPorAprobar: 2, recibosFallidos: null, sustitucionesBuscando: 3 };
  errorAuth = undefined; errorAdmin = undefined; errorLectura = undefined;
  autenticar = undefined; leer = undefined;
  llamadas.auth.length = 0; llamadas.admin = 0; llamadas.consultas.length = 0;
});
const pedir = () => new NextRequest('http://localhost/api/estado-estudio?studioId=ajeno&rol=PROPIETARIO', {
  headers: { 'x-studio-id': 'ajeno', 'x-request-id': 'client-controlled' },
});

test('GET sin sesión: mismo 401, sin admin, conteos ni Flight', async () => {
  sesion = null; const req = pedir(); const res = await GET(req);
  assert.equal(res.status, 401); assert.deepEqual(await res.json(), { error: 'No autorizado' });
  assert.equal(llamadas.auth[0], req); assert.equal(llamadas.admin, 0); assert.equal(llamadas.consultas.length, 0);
});
test('GET autorizado: mismo DTO y JSON, una lectura con estudio/rol/usuario verificados', async () => {
  const antes = Date.now(); const req = pedir(); const res = await GET(req);
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type') ?? '', /application\/json/);
  const esperada = NextResponse.json(construirEstadoEstudio(conteos));
  assert.deepEqual([...res.headers.entries()], [...esperada.headers.entries()]);
  assert.deepEqual(await res.json(), await esperada.json());
  assert.equal(llamadas.auth[0], req); assert.equal(llamadas.admin, 1); assert.equal(llamadas.consultas.length, 1);
  const args = llamadas.consultas[0];
  assert.deepEqual(Object.keys(args).sort(), ['ahora', 'rol', 'studioId', 'userId']);
  assert.equal(args.studioId, 'studio-a'); assert.equal(args.rol, 'PROPIETARIO'); assert.equal(args.userId, 'staff-a');
  assert.ok(args.ahora instanceof Date && +args.ahora >= antes && +args.ahora <= Date.now());
});
test('un rol sin fuentes conserva aplica=false y no adquiere fuentes financieras', async () => {
  sesion = { studioId: 'studio-a', userId: 'staff-a', rol: 'INSTRUCTOR' }; conteos = {};
  const res = await GET(pedir()); const body = await res.json();
  assert.equal(res.status, 200); assert.equal(body.aplica, false); assert.equal(body.nDecidir, 0);
  assert.equal(llamadas.consultas[0].rol, 'INSTRUCTOR');
  assert.deepEqual(body, JSON.parse(JSON.stringify(construirEstadoEstudio({}))));
});
test('error de autorización se propaga idéntico y no llega a BD', async () => {
  errorAuth = new Error('synthetic-auth-failure');
  await assert.rejects(GET(pedir()), e => e === errorAuth);
  assert.equal(llamadas.admin, 0); assert.equal(llamadas.consultas.length, 0);
});
test('error del cliente admin se propaga idéntico sin reintentos', async () => {
  errorAdmin = new Error('synthetic-admin-failure');
  await assert.rejects(GET(pedir()), e => e === errorAdmin);
  assert.equal(llamadas.admin, 1); assert.equal(llamadas.consultas.length, 0);
});
test('error de lectura se propaga idéntico; no se convierte en 200 ni inventa ceros', async () => {
  errorLectura = new Error('synthetic-read-failure');
  await assert.rejects(GET(pedir()), e => e === errorLectura);
  assert.equal(llamadas.admin, 1); assert.equal(llamadas.consultas.length, 1);
});
test('error de construcción del DTO tampoco se absorbe', async () => {
  const original = new Error('synthetic-dto-failure');
  conteos = Object.defineProperty({}, 'reservasPorAprobar', { get() { throw original; } });
  await assert.rejects(GET(pedir()), e => e === original);
});
test('dos GET concurrentes mantienen sus sesiones y respuestas separadas', async () => {
  const a = new NextRequest('http://localhost/api/estado-estudio?synthetic=a');
  const b = new NextRequest('http://localhost/api/estado-estudio?synthetic=b');
  autenticar = async req => ({ studioId: req === a ? 'studio-a' : 'studio-b', userId: req === a ? 'staff-a' : 'staff-b', rol: 'PROPIETARIO' });
  let release!: () => void;
  const bloqueado = new Promise<void>(resolve => { release = resolve; });
  leer = async args => { if (args.studioId === 'studio-a') await bloqueado; return { reservasPorAprobar: args.studioId === 'studio-a' ? 1 : 7 }; };
  const pa = GET(a); const pb = GET(b);
  assert.equal((await (await pb).json()).nDecidir, 7); release();
  assert.equal((await (await pa).json()).nDecidir, 1);
  assert.deepEqual(llamadas.consultas.map(c => [c.studioId, c.userId]), [['studio-a', 'staff-a'], ['studio-b', 'staff-b']]);
});
