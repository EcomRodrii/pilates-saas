import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decisionEnAppManager, esAppManager, fondoOscuroEnManager, llevaAComprar, MARCA_UA_MANAGER, RUTA_NO_EN_LA_APP } from './reglas.ts';

test('solo la app Manager se reconoce como tal', () => {
  assert.equal(esAppManager(`Mozilla/5.0 (iPhone) TentareApp ${MARCA_UA_MANAGER}`), true);
  assert.equal(esAppManager('Mozilla/5.0 (iPhone) TentareApp'), false);
  assert.equal(esAppManager(null), false);
});

test('la hora se lee en la portada y en la entrada, y dentro de Manager la pone su armazón', () => {
  assert.equal(fondoOscuroEnManager('/manager'), true);
  assert.equal(fondoOscuroEnManager('/login'), true);
  for (const ruta of ['/manager/hoy', '/manager/ajustes']) assert.equal(fondoOscuroEnManager(ruta), null, ruta);
  assert.equal(fondoOscuroEnManager('/privacidad'), false);
});

test('las pantallas de compra no se abren', () => {
  for (const ruta of ['/suscripcion', '/precios', '/studio/abc/access_account/reactivate']) {
    assert.deepEqual(decisionEnAppManager(ruta, 'GET'), { tipo: 'ir', ruta: RUTA_NO_EN_LA_APP }, ruta);
  }
});

test('ninguna compra se puede escribir, y las lecturas siguen', () => {
  for (const ruta of ['/api/billing/checkout', '/api/billing/addons', '/api/billing/cambiar-plan', '/api/asistente/packs']) {
    assert.deepEqual(decisionEnAppManager(ruta, 'POST'), { tipo: 'prohibido' }, ruta);
  }
  assert.equal(decisionEnAppManager('/api/asistente/packs/estado', 'GET'), null);
  // El gate del panel y el webhook de Stripe no son compras.
  assert.equal(decisionEnAppManager('/api/billing/status', 'GET'), null);
  assert.equal(decisionEnAppManager('/api/billing/webhook', 'POST'), null);
});

test('no hay alta ni entrada de alumnas, y el panel no se toca', () => {
  assert.deepEqual(decisionEnAppManager('/crear-estudio', 'GET'), { tipo: 'ir', ruta: '/login' });
  assert.deepEqual(decisionEnAppManager('/app', 'GET'), { tipo: 'ir', ruta: '/manager' });
  for (const ruta of ['/manager', '/cobros', '/calendario', '/login', '/apps', '/api/cobros/marcar-cobrado', RUTA_NO_EN_LA_APP]) {
    assert.equal(decisionEnAppManager(ruta, 'POST'), null, ruta);
  }
});

test('la carcasa añade la marca que lee la web', () => {
  const config = readFileSync(new URL('../../capacitor.config.ts', import.meta.url), 'utf8');
  assert.match(config, /MARCA_UA_MANAGER/);
});

test('lo que lleva a elegir plan no se manda ni se enseña en la app', () => {
  assert.equal(llevaAComprar('/suscripcion'), true);
  assert.equal(llevaAComprar('/suscripcion?plan=estudio'), true);
  assert.equal(llevaAComprar('/calendario?clase=x'), false);
  assert.equal(llevaAComprar(null), false);
});
