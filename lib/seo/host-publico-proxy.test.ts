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

const PANEL_ABRE = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

test('la ayuda, el blog y lo legal se abren en www, sin tocar la navegación interna del panel ni la app Manager', async () => {
  const url = 'https://admin.tentare.app/ayuda/bonos/tipos-de-bono?utm_source=ejemplo';
  for (const headers of [undefined, PANEL_ABRE]) {
    const r = await proxy(new NextRequest(url, { headers }));
    assert.equal(r.status, 308);
    assert.equal(r.headers.get('location'), `${urlDe('/ayuda/bonos/tipos-de-bono')}?utm_source=ejemplo`);
  }
  for (const headers of [
    { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' },
    { ...PANEL_ABRE, 'user-agent': 'Mozilla/5.0 (iPhone) TentareApp TentareManager' },
  ]) {
    const r = await proxy(new NextRequest(url, { headers }));
    assert.equal(r.headers.get('location'), null);
    assert.equal(r.headers.get('x-middleware-next'), '1');
  }
});

test('el panel dice que no se indexe; www y Network no llevan esa señal', async () => {
  const señal = async (url: string) => (await proxy(new NextRequest(url, { headers: PANEL_ABRE }))).headers.get('x-robots-tag');
  for (const path of ['/dashboard', '/clientas', '/configuracion', '/login']) assert.equal(await señal(`https://admin.tentare.app${path}`), 'noindex, nofollow', path);
  for (const url of ['https://admin.tentare.app/network/terminos', urlDe('/precios'), urlDe('/ayuda'), urlDe('/')]) assert.equal(await señal(url), null, url);
});

test('dashboard e imports mandan la web a www, con redirección temporal, sin tocar la sesión de dashboard', async () => {
  for (const [desde, a] of [
    ['https://imports.tentare.app/login', 'https://admin.tentare.app/login'],
    ['https://dashboard.tentare.app/precios?utm_source=x', `${urlDe('/precios')}?utm_source=x`],
    ['https://imports.tentare.app/', new URL(urlDe('/')).href],
  ]) {
    const r = await proxy(new NextRequest(desde, { headers: PANEL_ABRE }));
    assert.equal(r.status, 307, desde);
    assert.equal(r.headers.get('location'), a);
  }
  for (const url of ['https://dashboard.tentare.app/clientas/abc?tab=bonos', 'https://dashboard.tentare.app/login', 'https://dashboard.tentare.app/portal/un-estudio', 'https://imports.tentare.app/un-estudio/index.html', 'https://dashboard.tentare.app/api/stripe/webhook']) {
    assert.equal((await proxy(new NextRequest(url, { headers: PANEL_ABRE }))).headers.get('location'), null, url);
  }
});

test('un envío nunca se redirige, y la vista previa de Editions sigue en el host donde se abrió', async () => {
  for (const url of ['https://admin.tentare.app/precios', 'https://admin.tentare.app/ayuda', 'https://dashboard.tentare.app/precios', 'https://imports.tentare.app/login']) {
    assert.equal((await proxy(new NextRequest(url, { method: 'POST', headers: PANEL_ABRE }))).headers.get('location'), null, url);
  }
  const conVista = { ...PANEL_ABRE, cookie: 'tentare_editions_vp=x' };
  assert.equal((await proxy(new NextRequest('https://admin.tentare.app/editions/2027', { headers: conVista }))).headers.get('location'), null);
});
