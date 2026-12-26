import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { debeRedirigirPanelAAdmin, raizDeAdmin } from './admin-host.ts';
import { RUTA_CALLBACK_OAUTH } from '../oauth-state.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';

test('admin.tentare.app a secas: en el teléfono es el panel; en el ordenador, la web pública', () => {
  assert.equal(raizDeAdmin('admin.tentare.app', '/', IPHONE), 'panel');
  assert.equal(raizDeAdmin('ADMIN.TENTARE.APP:443', '/', IPHONE), 'panel');
  assert.equal(raizDeAdmin('admin.tentare.app', '/', MAC), 'web');
  assert.equal(raizDeAdmin('admin.tentare.app', '/', null), 'web');
});

test('no redirige rutas internas ni la home pública de Tentare', () => {
  for (const [host, ruta] of [['admin.tentare.app', '/login'], ['admin.tentare.app', '/configuracion'], ['www.tentare.app', '/'], ['tentare.app', '/'], ['admin.tentare.app.evil.test', '/']]) {
    for (const ua of [IPHONE, MAC]) assert.equal(raizDeAdmin(host, ruta, ua), null, host + ruta);
  }
});

test('el login, el registro y todas las rutas del panel se sirven en admin', () => {
  for (const host of ['tentare.app', 'www.tentare.app', 'app.tentare.app']) {
    for (const path of ['/login', '/crear-estudio', '/invitacion', '/dashboard', '/interno', '/configuracion/apariencia', '/clientas/123', '/network/mensajes', '/manager/hoy', '/manager/clase/abc']) {
      assert.equal(debeRedirigirPanelAAdmin(host, path), true, `${host}${path}`);
    }
  }
});

test('la vuelta de cada conexión OAuth llega al host donde el panel fijó la cookie', () => {
  // Se comprueba contra las rutas reales: un proveedor nuevo que falte aquí no podría conectarse nunca.
  for (const [proveedor, ruta] of Object.entries(RUTA_CALLBACK_OAUTH)) {
    assert.equal(debeRedirigirPanelAAdmin('www.tentare.app', ruta), true, proveedor);
    assert.equal(debeRedirigirPanelAAdmin('admin.tentare.app', ruta), false, proveedor);
  }
});

test('conserva la landing, las rutas de clientes y los hosts de preview', () => {
  for (const [host, path] of [
    ['tentare.app', '/'], ['tentare.app', '/precios'], ['app.tentare.app', '/portal/estudio/acceso'],
    ['app.tentare.app', '/network'], ['app.tentare.app', '/network/instructoras'],
    ['app.tentare.app', '/network/oportunidades'], ['tentare.app', '/verify/certificado'], ['www.tentare.app', '/manager'], ['pilates-saas.vercel.app', '/dashboard'],
  ]) assert.equal(debeRedirigirPanelAAdmin(host, path), false, `${host}${path}`);
});

test('Supabase admite volver al dominio del panel tras entrar', () => {
  // El panel pide volver a su propio origen; un origen fuera de la lista cae a la portada y la sesión no entra.
  const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8');
  const lista = config.match(/^additional_redirect_urls = (\[.*\])$/m)?.[1] ?? '[]';
  assert.ok((JSON.parse(lista) as string[]).includes('https://admin.tentare.app/**'));
});
