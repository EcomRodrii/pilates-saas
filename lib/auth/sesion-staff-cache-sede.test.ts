import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

// Quien acepta una invitación tiene en la caché de equipo (lib/auth-server.ts) la
// lista de ANTES de unirse. Aquí corre la función de verdad con la red simulada:
// al elegir el estudio nuevo, el servidor tiene que resolver ese y no el de siempre.

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
  SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
});

const base64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const token = (sub: string) =>
  `${base64({ alg: 'HS256', typ: 'JWT' })}.${base64({ sub, role: 'authenticated', aal: 'aal1', email: `${sub}@prueba.test`, exp: 4102444800 })}.${base64('firma')}`;

type Ficha = { studio_id: string; rol: string; nombre: string; activo: boolean | null };
let quien = '';
let fichas: Ficha[] = [];
let propios: { id: string; nombre: string }[] = [];
let elegida: string | null = null;
let falla = false;
let fallaElegida = false;
let lecturasDeFichas = 0;

mock.method(globalThis, 'fetch', async (entrada: string | URL | Request) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  const exige = url.searchParams.has('exigir_doble_factor') || url.searchParams.has('studios.exigir_doble_factor');
  switch (url.pathname) {
    case '/auth/v1/user': return Response.json({ id: quien, email: `${quien}@prueba.test`, aud: 'authenticated' });
    case '/rest/v1/rpc/factores_mfa_de': return Response.json([]);
    case '/rest/v1/sesion_activa':
      if (fallaElegida) return Response.json({ message: 'no' }, { status: 400 });
      return Response.json(elegida ? [{ studio_id: elegida }] : []);
    case '/rest/v1/instructores':
      if (exige) return Response.json([]);
      lecturasDeFichas++;
      return falla ? Response.json({ message: 'no' }, { status: 400 }) : Response.json(fichas);
    case '/rest/v1/studios': return Response.json(exige ? [] : propios);
    default: throw new Error(`Petición inesperada: ${url}`);
  }
});

const { resolverSesionStaffConPaso, verificarSesionStaff } = await import('../auth-server.ts');
const { NextRequest } = await import('next/server');
const peticion = () => new NextRequest('http://tentare.prueba/api/x', { headers: { authorization: `Bearer ${token(quien)}` } });
const entrar = () => verificarSesionStaff(peticion());

const INVITA: Ficha = { studio_id: 'studio-invita', rol: 'RECEPCION', nombre: 'Marta', activo: true };

let n = 0;
beforeEach(() => {
  // Una cuenta por prueba: la caché es del proceso y va por usuario.
  quien = `cuenta-${++n}`;
  fichas = []; propios = [{ id: 'studio-propio', nombre: 'Estudio Propio' }];
  elegida = null; falla = false; fallaElegida = false; lecturasDeFichas = 0;
});

test('recién unida y con la caché de antes: al elegir el estudio que invitó, entra en ese y con su rol', async () => {
  const antes = await entrar();
  assert.deepEqual([antes?.studioId, antes?.rol], ['studio-propio', 'PROPIETARIO']);

  fichas = [INVITA]; elegida = 'studio-invita';
  const despues = await entrar();
  assert.deepEqual([despues?.studioId, despues?.rol], ['studio-invita', 'RECEPCION']);

  elegida = 'studio-propio';
  const devuelta = await entrar();
  assert.deepEqual([devuelta?.studioId, devuelta?.rol], ['studio-propio', 'PROPIETARIO']);
});

test('varias peticiones a la vez comparten la relectura', async () => {
  await entrar();
  fichas = [INVITA]; elegida = 'studio-invita';
  const sesiones = await Promise.all([entrar(), entrar(), entrar(), entrar()]);
  assert.deepEqual(sesiones.map(s => s?.studioId), Array(4).fill('studio-invita'));
  assert.equal(lecturasDeFichas, 2, 'la primera y una sola relectura');
});

test('una sede guardada que no es suya no entra, ni se salta la caché en cada petición', async () => {
  elegida = 'studio-ajeno';
  for (let i = 0; i < 5; i++) assert.equal((await entrar())?.studioId, 'studio-propio');
  assert.equal(lecturasDeFichas, 2, 'se comprueba una vez y se recuerda');
});

test('quien no tenía ningún estudio y se une a uno entra al momento', async () => {
  propios = [];
  assert.equal(await entrar(), null);
  fichas = [INVITA];
  const sesion = await entrar();
  assert.deepEqual([sesion?.studioId, sesion?.rol], ['studio-invita', 'RECEPCION']);
});

test('sin ningún estudio y con una sede guardada de antes no se lee dos veces por petición', async () => {
  propios = []; elegida = 'studio-ajeno';
  for (let i = 0; i < 3; i++) assert.equal(await entrar(), null);
  assert.equal(lecturasDeFichas, 3);
});

test('una ficha de baja no da acceso aunque sea la sede guardada', async () => {
  fichas = [{ ...INVITA, activo: false }]; elegida = 'studio-invita';
  assert.equal((await entrar())?.studioId, 'studio-propio');
});

test('si la lectura falla no se insiste en la misma petición', async () => {
  elegida = 'studio-invita'; falla = true;
  await entrar();
  assert.equal(lecturasDeFichas, 1);
});

// Una lectura que falla no puede cambiar a nadie de sede ni decirle que no lleva ninguna.
test('con dos sedes y sin poder leer cuál tiene elegida, no se atiende en la otra', async () => {
  fichas = [INVITA]; elegida = 'studio-propio'; fallaElegida = true;
  assert.equal(await entrar(), null);
  await assert.rejects(resolverSesionStaffConPaso(peticion(), { lanzaSiNoSeLeyo: true }), /No se ha podido leer/);
  fallaElegida = false;
  assert.equal((await entrar())?.studioId, 'studio-propio');
});

test('con una sola sede no hay duda: se entra aunque no se lea la elegida', async () => {
  fallaElegida = true;
  assert.equal((await entrar())?.studioId, 'studio-propio');
});

test('la sede elegida es de una ficha que no se ha podido leer: no se cae a la propia', async () => {
  fichas = [INVITA]; elegida = 'studio-invita'; falla = true;
  assert.equal(await entrar(), null);
  await assert.rejects(resolverSesionStaffConPaso(peticion(), { lanzaSiNoSeLeyo: true }), /No se ha podido leer/);
});

test('sin leer ni la elegida ni el equipo, una sola sede a la vista no se da por la única', async () => {
  fichas = [INVITA]; elegida = 'studio-invita'; falla = true; fallaElegida = true;
  assert.equal(await entrar(), null);
  await assert.rejects(resolverSesionStaffConPaso(peticion(), { lanzaSiNoSeLeyo: true }), /No se ha podido leer/);
});

test('con un solo estudio y sin sede guardada, que no se lean las fichas no cierra el panel', async () => {
  falla = true;
  assert.equal((await entrar())?.studioId, 'studio-propio');
});

test('sin ningún estudio, leído bien, es «no pasa» y no un fallo', async () => {
  propios = [];
  assert.equal(await resolverSesionStaffConPaso(peticion(), { lanzaSiNoSeLeyo: true }), null);
});

test('«a dónde va»: sin poder leerlo contesta 503, no «no tienes estudio»', async () => {
  const { GET } = await import('../../app/api/auth/destino-post-login/route.ts');
  fichas = [INVITA]; elegida = 'studio-propio'; fallaElegida = true;
  const res = await GET(peticion());
  assert.equal(res.status, 503);
  assert.match(((await res.json()) as { error: string }).error, /Vuelve a intentarlo/);
});
