// La vista previa de la Clase fija con cuentas ficticias: nada toca la red ni Supabase; son dobles de auth y de fetch.
// Cubre los cuatro casos del incidente: 401 recuperable sin aviso, sesión perdida de verdad, app reanudada con la red dormida
// e identidad equivocada (no se arregla renovando).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AuthRetryableFetchError, AuthApiError } from '@supabase/auth-js';
import { leerCredencial, recuperarCredencial, type ClienteAuth, type DepsRecuperar, type RespuestaAuth } from './sesion-portal.ts';
import { credencialParaEscribir, lecturaConSesion, type Credenciales, type Peticion } from './previsualizar-con-sesion.ts';

const ok = (t: string): RespuestaAuth => ({ data: { session: { access_token: t } }, error: null });
const nada = (error: unknown = null): RespuestaAuth => ({ data: { session: null }, error });
const sinRedErr = () => new AuthRetryableFetchError('Failed to fetch', 0);
const rechazada = () => new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found');

/** Cliente de auth ficticio: lo que devuelve cada llamada, en orden, y cuántas veces se le llamó. */
function auth(getSession: RespuestaAuth[], refresh: RespuestaAuth[] = []) {
  const n = { get: 0, refresh: 0 };
  const c: ClienteAuth = {
    getSession: async () => getSession[Math.min(n.get++, getSession.length - 1)],
    refreshSession: async () => refresh[Math.min(n.refresh++, refresh.length - 1)],
  };
  return { c, n };
}
function deps(principal: ClienteAuth, aux: ClienteAuth, opts: { enLinea?: boolean; vuelveRed?: boolean } = {}): DepsRecuperar {
  return { auth: principal, auxiliar: () => aux, enLinea: () => opts.enLinea ?? true, esperarRed: async () => opts.vuelveRed ?? false };
}
function creds(d: DepsRecuperar): Credenciales {
  return { leer: () => leerCredencial(d.auth), recuperar: (o) => recuperarCredencial(d, o) };
}
/** Servidor ficticio: contesta según el token con que le piden, y apunta cada petición. */
function servidor(respuestas: Record<string, { status: number; cuerpo: unknown }>) {
  const visto: string[] = [];
  const p = (c: Credenciales): Peticion => ({
    credenciales: c,
    enviar: async (token) => { visto.push(token); return respuestas[token] ?? { status: 401, cuerpo: { codigo: 'sin-sesion' } }; },
  });
  return { visto, p };
}
const PLAN = { status: 200, cuerpo: { plan: { fechas: [] } } };

test('primer intento sin sesión leída por el fallo de red guardado: se recupera ANTES de enviar y sale una sola petición', async () => {
  // Es el caso de iOS al volver del segundo plano: getSession() devuelve null + error de red (fallo guardado 60 s).
  const principal = auth([nada(sinRedErr())]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ nuevo: PLAN });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.equal(r.ok, true);
  assert.deepEqual(s.visto, ['nuevo'], 'nunca sale una petición sin credencial: ni una sin Authorization ni dos');
  assert.equal(aux.n.refresh, 1);
});

test('401 por sesión con token caducado: se renueva y se repite UNA vez, sin aviso', async () => {
  const principal = auth([ok('viejo')]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ viejo: { status: 401, cuerpo: { codigo: 'sin-sesion' } }, nuevo: PLAN });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.equal(r.ok, true);
  assert.deepEqual(s.visto, ['viejo', 'nuevo']);
  assert.equal(aux.n.refresh, 1);
});

test('si tras renovar vuelve a dar 401, se para ahí: nunca más de dos peticiones', async () => {
  const principal = auth([ok('viejo')]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ viejo: { status: 401, cuerpo: { codigo: 'sin-sesion' } }, nuevo: { status: 401, cuerpo: { codigo: 'sin-sesion' } } });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'sesion' });
  assert.equal(s.visto.length, 2);
});

test('sesión perdida de verdad (el servidor rechaza la renovación): pide entrar, sin segunda petición', async () => {
  const principal = auth([ok('viejo')]);
  const aux = auth([], [nada(rechazada())]);
  const s = servidor({ viejo: { status: 401, cuerpo: { codigo: 'sin-sesion' } } });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'sesion' });
  assert.deepEqual(s.visto, ['viejo']);
});

test('sin sesión guardada: no sale ninguna petición y se pide entrar', async () => {
  const principal = auth([nada()]);
  const aux = auth([], [nada()]);
  const s = servidor({});
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'sesion' });
  assert.equal(s.visto.length, 0);
  assert.equal(aux.n.refresh, 0, 'sin refresh token no hay nada que renovar');
});

test('app reanudada sin red: espera a que vuelva; si no vuelve, «sin conexión» (reintentable), no «sesión caducada»', async () => {
  const principal = auth([nada(sinRedErr())]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ nuevo: PLAN });
  const sinRed = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c, { enLinea: false, vuelveRed: false }))));
  assert.deepEqual(sinRed, { ok: false, fallo: 'sin-red' });
  assert.equal(s.visto.length, 0);
  // Y si la red vuelve mientras espera, sigue y funciona.
  const vuelve = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c, { enLinea: false, vuelveRed: true }))));
  assert.equal(vuelve.ok, true);
});

test('la renovación falla por la red: «sin conexión», no se manda a entrar', async () => {
  const principal = auth([nada(sinRedErr())]);
  const aux = auth([], [nada(sinRedErr())]);
  const s = servidor({});
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'sin-red' });
});

test('identidad equivocada (no es de este estudio): bloqueada, sin renovar ni repetir', async () => {
  const principal = auth([ok('otra-cuenta')]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ 'otra-cuenta': { status: 401, cuerpo: { codigo: 'no-es-socia' } } });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'identidad' });
  assert.equal(s.visto.length, 1);
  assert.equal(aux.n.refresh, 0);
});

test('falta el segundo paso: bloqueada, sin renovar ni repetir', async () => {
  const principal = auth([ok('t')]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ t: { status: 401, cuerpo: { codigo: 'segundo-paso' } } });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.deepEqual(r, { ok: false, fallo: 'segundo-paso' });
  assert.equal(aux.n.refresh, 0);
});

test('un 4xx/5xx que no es 401 no se reintenta ni se toca la sesión', async () => {
  const principal = auth([ok('t')]);
  const aux = auth([], [ok('nuevo')]);
  const s = servidor({ t: { status: 500, cuerpo: { error: 'boom' } } });
  const r = await lecturaConSesion(s.p(creds(deps(principal.c, aux.c))));
  assert.equal(r.ok && r.status, 500);
  assert.equal(s.visto.length, 1);
  assert.equal(aux.n.refresh, 0);
});

test('un fallo de red al enviar no se reintenta solo', async () => {
  const principal = auth([ok('t')]);
  const aux = auth([], [ok('nuevo')]);
  let envios = 0;
  const r = await lecturaConSesion({ credenciales: creds(deps(principal.c, aux.c)), enviar: async () => { envios++; throw new Error('red'); } });
  assert.deepEqual(r, { ok: false, fallo: 'red' });
  assert.equal(envios, 1);
});

test('dos recuperaciones a la vez comparten UNA renovación (no se rota dos veces el mismo refresh token)', async () => {
  const principal = auth([nada(sinRedErr())]);
  const aux = auth([], [ok('nuevo')]);
  const d = deps(principal.c, aux.c);
  const [a, b] = await Promise.all([recuperarCredencial(d, { forzar: true }), recuperarCredencial(d, { forzar: true })]);
  assert.deepEqual(a, { ok: true, token: 'nuevo' });
  assert.deepEqual(b, { ok: true, token: 'nuevo' });
  assert.equal(aux.n.refresh, 1);
});

test('escribir: la credencial se recupera ANTES, pero la escritura no se repite (credencialParaEscribir solo prepara el token)', async () => {
  const principal = auth([nada(sinRedErr())]);
  const aux = auth([], [ok('nuevo')]);
  const r = await credencialParaEscribir(creds(deps(principal.c, aux.c)));
  assert.deepEqual(r, { ok: true, token: 'nuevo' });
  const perdida = await credencialParaEscribir(creds(deps(auth([nada()]).c, aux.c)));
  assert.deepEqual(perdida, { ok: false, fallo: 'sesion' });
});

test('las escrituras de plaza-fija-peticion.ts no usan lecturaConSesion (no se reintentan solas)', () => {
  const f = readFileSync(new URL('./plaza-fija-peticion.ts', import.meta.url), 'utf8');
  assert.equal((f.match(/lecturaConSesion\(/g) ?? []).length, 1, 'solo la vista previa');
  const previsualizar = f.indexOf('export async function previsualizarClaseFijaAlumna');
  assert.ok(f.indexOf('lecturaConSesion(') > previsualizar);
});

test('la ruta mantiene TODOS sus controles y solo añade el motivo del 401', () => {
  const r = readFileSync(new URL('../../app/api/public/plaza-fija/route.ts', import.meta.url), 'utf8');
  const i = r.indexOf('usuarioSupabaseConPaso(req)');
  assert.ok(i > 0);
  const tramo = r.slice(i, i + 900);
  for (const codigo of ['sin-sesion', 'segundo-paso', 'no-es-socia']) assert.ok(tramo.includes(`codigo: '${codigo}'`), codigo);
  assert.equal((tramo.match(/status: 401/g) ?? []).length, 3, 'los tres siguen siendo 401');
  assert.ok(tramo.indexOf("paso === 'doble_factor'") < tramo.indexOf('socioAutenticado('), 'el segundo paso se comprueba antes de la socia');
});
