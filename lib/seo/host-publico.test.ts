import test from 'node:test';
import assert from 'node:assert/strict';
import {
  destinoDeDocs, destinoDeHostConCopia, destinoDeSeccionPublica, destinoPublicoDesdeAdmin, esAperturaDePagina, esPrivadoEnAdmin,
} from './host-publico.ts';
import { PAGINAS, urlDe } from './paginas.ts';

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

test('ninguna página pública del registro se queda con su copia en admin, salvo la portada y Network', () => {
  const conCopia = PAGINAS.map((p) => p.path)
    .filter((p) => !destinoPublicoDesdeAdmin('admin.tentare.app', p) && !destinoDeSeccionPublica('admin.tentare.app', p));
  assert.deepEqual(conCopia.filter((p) => p !== '/' && !p.startsWith('/network')), []);
});

test('las secciones públicas de admin van a la misma dirección de www; panel, reservas y app se quedan', () => {
  for (const path of ['/ayuda', '/ayuda/pagos/conectar-el-datafono', '/blog/marcos-roca', '/privacidad', '/editions/2027', '/estudios/ejemplo', '/academy']) {
    assert.equal(destinoDeSeccionPublica('ADMIN.tentare.app:443', path), urlDe(path), path);
    assert.equal(destinoDeSeccionPublica('www.tentare.app', path), null, path);
  }
  // /reservar: los widgets pegados con admin solo atienden mensajes de admin.
  for (const path of ['/', '/dashboard', '/login', '/reservar/ejemplo', '/portal/ejemplo', '/i/ejemplo', '/network', '/network/terminos', '/api/health', '/ayudante', '/manager']) {
    assert.equal(destinoDeSeccionPublica('admin.tentare.app', path), null, path);
  }
});

test('esAperturaDePagina: personas y buscadores sí; imágenes, marcos y datos de Next no', () => {
  const con = (h: Record<string, string>) => esAperturaDePagina(new Headers(h));
  assert.equal(con({}), true, 'un buscador no manda estas cabeceras');
  assert.equal(con({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }), true);
  assert.equal(con({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' }), false);
  assert.equal(con({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }), false);
  assert.equal(con({ 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' }), false);
});

test('admin no se indexa, salvo Network', () => {
  for (const path of ['/dashboard', '/clientas', '/login', '/manager', '/ayuda']) assert.equal(esPrivadoEnAdmin('admin.tentare.app', path), true, path);
  for (const path of ['/network', '/network/terminos']) assert.equal(esPrivadoEnAdmin('admin.tentare.app', path), false, path);
  assert.equal(esPrivadoEnAdmin('www.tentare.app', '/precios'), false);
});

test('dashboard e imports: el panel va a admin, la web a www y lo suyo se queda', () => {
  for (const host of ['dashboard.tentare.app', 'IMPORTS.tentare.app']) {
    for (const path of ['/dashboard', '/clientas/abc', '/login', '/crear-estudio', '/network/reanudar', '/manager', '/manager/agenda']) {
      assert.equal(destinoDeHostConCopia(host, path), `https://admin.tentare.app${path}`, `${host}${path}`);
    }
    for (const path of ['/', '/precios', '/ayuda/empezar', '/estudios/ejemplo', '/portal/ejemplo', '/app', '/sitemap.xml']) {
      assert.equal(destinoDeHostConCopia(host, path), urlDe(path), `${host}${path}`);
    }
    // Un tema importado (imports.tentare.app/<slug>/…), la API y las verificaciones de dominio.
    for (const path of ['/un-estudio', '/un-estudio/estilos/tema.css', '/api/stripe/webhook', '/tema-publicado/un-estudio', '/.well-known/x', '/reservar/un-estudio']) {
      assert.equal(destinoDeHostConCopia(host, path), null, `${host}${path}`);
    }
  }
  for (const host of ['www.tentare.app', 'admin.tentare.app', 'dashboard.tentare.app.evil.invalid', 'localhost']) {
    assert.equal(destinoDeHostConCopia(host, '/dashboard'), null, host);
  }
});
