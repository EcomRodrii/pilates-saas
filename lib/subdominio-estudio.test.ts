import test from 'node:test';
import assert from 'node:assert/strict';
import { destinoDeSubdominio } from './subdominio-estudio.ts';

test('la raíz del subdominio de un estudio lleva a su app', () => {
  assert.equal(destinoDeSubdominio('mi-estudio.tentare.app', '/'), 'https://www.tentare.app/portal/mi-estudio');
  assert.equal(destinoDeSubdominio('Mi-Estudio.TENTARE.app:443', '/'), 'https://www.tentare.app/portal/mi-estudio');
});

test('conserva la ruta, tanto si ya es de la app como si no', () => {
  assert.equal(destinoDeSubdominio('mi-estudio.tentare.app', '/bonos'), 'https://www.tentare.app/portal/mi-estudio/bonos');
  assert.equal(destinoDeSubdominio('mi-estudio.tentare.app', '/portal/mi-estudio/bonos'), 'https://www.tentare.app/portal/mi-estudio/bonos');
});

test('los hosts del producto y del correo no son de ningún estudio', () => {
  for (const host of [
    'tentare.app', 'www.tentare.app', 'app.tentare.app', 'admin.tentare.app', 'api.tentare.app',
    'docs.tentare.app', 'imports.tentare.app', 'send.tentare.app', 'autoconfig.tentare.app',
    'a.b.tentare.app', 'mi-estudio.tentare.app.evil.test', 'localhost', 'pilates-saas-six.vercel.app',
  ]) {
    assert.equal(destinoDeSubdominio(host, '/'), null, host);
  }
});

test('las verificaciones de dominio no se redirigen', () => {
  assert.equal(destinoDeSubdominio('mi-estudio.tentare.app', '/.well-known/apple-app-site-association'), null);
});
