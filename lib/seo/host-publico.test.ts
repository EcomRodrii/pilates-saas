import test from 'node:test';
import assert from 'node:assert/strict';
import { destinoPublicoDesdeAdmin } from './host-publico.ts';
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
