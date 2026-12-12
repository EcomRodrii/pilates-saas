import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { debeRedirigirPanelAAdmin, raizAdminVaAlLogin } from './admin-host.ts';

test('la raíz de admin.tentare.app abre el inicio de sesión', () => {
  assert.equal(raizAdminVaAlLogin('admin.tentare.app', '/'), true);
  assert.equal(raizAdminVaAlLogin('ADMIN.TENTARE.APP', '/'), true);
});

test('no redirige rutas internas ni la home pública de Tentare', () => {
  assert.equal(raizAdminVaAlLogin('admin.tentare.app', '/login'), false);
  assert.equal(raizAdminVaAlLogin('admin.tentare.app', '/configuracion'), false);
  assert.equal(raizAdminVaAlLogin('www.tentare.app', '/'), false);
  assert.equal(raizAdminVaAlLogin('tentare.app', '/'), false);
  assert.equal(raizAdminVaAlLogin('admin.tentare.app.evil.test', '/'), false);
});

test('el login, el registro y todas las rutas del panel se sirven en admin', () => {
  for (const host of ['tentare.app', 'www.tentare.app', 'app.tentare.app']) {
    for (const path of ['/login', '/crear-estudio', '/invitacion', '/dashboard', '/interno', '/configuracion/apariencia', '/clientas/123', '/network/mensajes']) {
      assert.equal(debeRedirigirPanelAAdmin(host, path), true, `${host}${path}`);
    }
  }
});

test('conserva la landing, las rutas de alumnas y los hosts de preview', () => {
  for (const [host, path] of [
    ['tentare.app', '/'], ['tentare.app', '/precios'], ['app.tentare.app', '/portal/estudio/acceso'],
    ['app.tentare.app', '/network'], ['app.tentare.app', '/network/instructoras'],
    ['app.tentare.app', '/network/oportunidades'], ['tentare.app', '/verify/certificado'], ['pilates-saas.vercel.app', '/dashboard'],
  ]) assert.equal(debeRedirigirPanelAAdmin(host, path), false, `${host}${path}`);
});

test('Supabase admite volver al dominio del panel tras entrar', () => {
  // El panel pide volver a su propio origen; un origen fuera de la lista cae a la portada y la sesión no entra.
  const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8');
  const lista = config.match(/^additional_redirect_urls = (\[.*\])$/m)?.[1] ?? '[]';
  assert.ok((JSON.parse(lista) as string[]).includes('https://admin.tentare.app/**'));
});


test('las fichas y el índice público de estudios no van al panel; los prefijos parecidos sí', () => {
  for (const host of ['tentare.app', 'www.tentare.app', 'app.tentare.app']) {
    for (const path of ['/network/estudios', '/network/estudios/mi-estudio', '/network/instructoras/ana', '/network/crear-perfil', '/network/terminos', '/network/privacidad']) {
      assert.equal(debeRedirigirPanelAAdmin(host, path), false);
    }
    for (const path of ['/network/estudios-privados', '/network/instructoras-privado', '/network/mensajes']) {
      assert.equal(debeRedirigirPanelAAdmin(host, path), true);
    }
  }
});
