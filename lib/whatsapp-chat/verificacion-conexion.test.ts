import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verificarConexion, type LecturasMeta } from './verificacion-conexion.ts';

const buenas: LecturasMeta = {
  cuenta: async () => ({ ok: true }),
  numero: async () => ({ ok: true, enAppBusiness: false, wabaDelNumero: 'w1' }),
  appsSuscritas: async () => ['app-tentare'],
};

test('conectado solo con cuenta, número Y suscripción verificados', async () => {
  const r = await verificarConexion(buenas, { appId: 'app-tentare' });
  assert.equal(r.conectado, true);
  assert.equal(r.aviso, null);
  assert.equal(r.coexistencia, 'no');
});

test('sin suscripción NO está conectado aunque número y cuenta respondan (Meta no entregaría los mensajes)', async () => {
  const r = await verificarConexion({ ...buenas, appsSuscritas: async () => [] }, { appId: 'app-tentare' });
  assert.equal(r.conectado, false);
  assert.match(r.aviso ?? '', /no entrega los mensajes/);
});

test('suscrita otra app (no la de Tentare): no está conectado', async () => {
  const r = await verificarConexion({ ...buenas, appsSuscritas: async () => ['otra-app'] }, { appId: 'app-tentare' });
  assert.equal(r.conectado, false);
});

test('sin poder leer las suscripciones o sin META_APP_ID: no se afirma «Conectado»', async () => {
  assert.equal((await verificarConexion({ ...buenas, appsSuscritas: async () => null }, { appId: 'app-tentare' })).conectado, false);
  assert.equal((await verificarConexion(buenas, { appId: null })).conectado, false);
});

test('una llamada a Meta que explota cuenta como no verificada', async () => {
  const r = await verificarConexion({ ...buenas, cuenta: async () => { throw new Error('x'); } }, { appId: 'app-tentare' });
  assert.equal(r.cuentaOk, false);
  assert.equal(r.conectado, false);
});

test('coexistencia: sí, no o desconocida según lo que devuelva Meta', async () => {
  assert.equal((await verificarConexion({ ...buenas, numero: async () => ({ ok: true, enAppBusiness: true, wabaDelNumero: null }) }, { appId: 'app-tentare' })).coexistencia, 'si');
  assert.equal((await verificarConexion({ ...buenas, numero: async () => ({ ok: true, enAppBusiness: null, wabaDelNumero: null }) }, { appId: 'app-tentare' })).coexistencia, 'desconocida');
});
