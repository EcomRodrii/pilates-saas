import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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

test('no hay alta ni entrada de alumnas, y lo de la app se abre', () => {
  assert.deepEqual(decisionEnAppManager('/crear-estudio', 'GET'), { tipo: 'ir', ruta: '/login' });
  assert.deepEqual(decisionEnAppManager('/app', 'GET'), { tipo: 'ir', ruta: '/manager' });
  for (const ruta of ['/manager', '/manager/hoy', '/manager/cobros', '/login', '/verificar-acceso', '/clave-nueva', '/soporte', '/privacidad', '/api/cobros/marcar-cobrado', '/api/equipo', RUTA_NO_EN_LA_APP]) {
    assert.equal(decisionEnAppManager(ruta, 'POST'), null, ruta);
  }
});

test('el panel se abre dentro de la app, sección a sección; Network y lo interno de Tentare, no', () => {
  const secciones = readdirSync(new URL('../../app/(dashboard)', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/${d.name}`);
  assert.ok(secciones.includes('/dashboard') && secciones.length > 25);
  for (const ruta of [...secciones.filter((r) => r !== '/network'), '/calendario/pase', '/clientas/soc-1']) assert.equal(decisionEnAppManager(ruta, 'GET'), null, ruta);
  for (const ruta of ['/interno', '/interno/estudios', '/network', '/network/mensajes']) {
    assert.deepEqual(decisionEnAppManager(ruta, 'GET'), { tipo: 'ir', ruta: '/dashboard' }, ruta);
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
