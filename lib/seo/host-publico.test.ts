import test from 'node:test';
import assert from 'node:assert/strict';
import { destinoDeDocs, destinoPublicoDesdeAdmin } from './host-publico.ts';
import { urlDe } from './paginas.ts';

test('consolida las copias comerciales de admin y sus documentos de rastreo', () => {
  for (const path of ['/precios', '/soluciones', '/soluciones/estudio-de-pilates-reformer', '/comparativa', '/comparativa/tentare-vs-timp', '/recursos/mejor-software-para-estudios-de-pilates', '/robots.txt', '/sitemap.xml']) {
    assert.equal(destinoPublicoDesdeAdmin('ADMIN.TENTARE.APP', path), urlDe(path));
  }
});

test('no cambia acceso, reservas, integraciones, Network ni destinos no registrados', () => {
  for (const path of ['/', '/login', '/crear-estudio', '/cobros', '/configuracion', '/portal/ejemplo', '/reservar/ejemplo', '/api/stripe/webhook', '/network', '/network/instructoras', '/soluciones/no-existe', '/recursos/no-existe']) {
    assert.equal(destinoPublicoDesdeAdmin('admin.tentare.app', path), null, path);
  }
  for (const host of ['www.tentare.app', 'tentare.app', 'localhost', 'admin.tentare.app.evil.invalid', 'ejemplo.tentare.app']) {
    assert.equal(destinoPublicoDesdeAdmin(host, '/precios'), null, host);
  }
});

test('docs.tentare.app lleva al centro de ayuda de www, y solo ese host', () => {
  assert.equal(destinoDeDocs('docs.tentare.app', '/'), urlDe('/ayuda'));
  assert.equal(destinoDeDocs('DOCS.TENTARE.APP', '/ayuda'), urlDe('/ayuda'));
  assert.equal(destinoDeDocs('docs.tentare.app', '/ayuda/pagos/conectar-el-datafono'), urlDe('/ayuda/pagos/conectar-el-datafono'));
  assert.equal(destinoDeDocs('docs.tentare.app', '/precios'), urlDe('/ayuda'));
  assert.equal(destinoDeDocs('docs.tentare.app', '/ayudante'), urlDe('/ayuda'));
  for (const host of ['www.tentare.app', 'admin.tentare.app', 'docs.tentare.app.evil.invalid', 'localhost']) {
    assert.equal(destinoDeDocs(host, '/'), null, host);
  }
});
