import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy.ts';
import { urlDe } from './paginas.ts';

test('el proxy devuelve 308 al canonical público conservando los parámetros', async () => {
  for (const path of ['/precios', '/soluciones', '/soluciones/estudio-de-pilates-reformer', '/robots.txt', '/sitemap.xml']) {
    const response = await proxy(new NextRequest(`https://admin.tentare.app${path}?utm_source=ejemplo`));
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), `${urlDe(path)}?utm_source=ejemplo`);
  }
});

test('el proxy lleva la raíz de admin a la web y mantiene login, checkout, callbacks y Network', async () => {
  const root = await proxy(new NextRequest('https://admin.tentare.app/'));
  assert.equal(root.headers.get('location'), new URL(urlDe('/')).href);
  for (const path of ['/login', '/crear-estudio', '/cobros', '/api/stripe/webhook', '/network/instructoras']) {
    const response = await proxy(new NextRequest(`https://admin.tentare.app${path}`));
    assert.equal(response.headers.get('location'), null, path);
    assert.equal(response.headers.get('x-middleware-next'), '1', path);
  }
  const publicPage = await proxy(new NextRequest(urlDe('/precios')));
  assert.equal(publicPage.headers.get('location'), null);
});

test('el proxy redirige docs.tentare.app (308) al centro de ayuda de www conservando los parámetros', async () => {
  for (const [path, destino] of [['/', '/ayuda'], ['/ayuda', '/ayuda'], ['/ayuda/pagos/conectar-el-datafono', '/ayuda/pagos/conectar-el-datafono'], ['/cualquier-cosa', '/ayuda']]) {
    const response = await proxy(new NextRequest(`https://docs.tentare.app${path}?utm_source=ejemplo`));
    assert.equal(response.status, 308, path);
    assert.equal(response.headers.get('location'), `${urlDe(destino)}?utm_source=ejemplo`, path);
  }
});
