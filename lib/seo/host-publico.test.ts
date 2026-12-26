import test from 'node:test';
import assert from 'node:assert/strict';
import {
  destinoDeDocs, destinoDeHostConCopia, destinoDeSeccionPublica, destinoPublicoDesdeAdmin, esAperturaDePagina, esPrivado,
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

test('esAperturaDePagina: personas y buscadores sí; envíos, imágenes, marcos y datos de Next no', () => {
  const con = (h: Record<string, string>, metodo = 'GET') => esAperturaDePagina(metodo, new Headers(h));
  const abre = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  assert.equal(con({}), true, 'un buscador no manda estas cabeceras');
  assert.equal(con(abre), true);
  assert.equal(con(abre, 'HEAD'), true);
  for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) assert.equal(con(abre, metodo), false, metodo);
  assert.equal(con({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' }), false);
  assert.equal(con({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }), false);
  assert.equal(con({ 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' }), false);
});

test('lo privado de admin y dashboard no se indexa; Network, www y los temas importados no llevan esa señal', () => {
  for (const path of ['/dashboard', '/clientas', '/login', '/manager']) {
    assert.equal(esPrivado('admin.tentare.app', path), true, path);
    assert.equal(esPrivado('dashboard.tentare.app', path), true, path);
  }
  for (const [host, path] of [['admin.tentare.app', '/network/terminos'], ['dashboard.tentare.app', '/precios'], ['imports.tentare.app', '/un-estudio'], ['www.tentare.app', '/precios']]) {
    assert.equal(esPrivado(host, path), false, `${host}${path}`);
  }
});

test('dashboard e imports: la web va a www y lo demás se queda; el panel solo sale de imports', () => {
  for (const host of ['dashboard.tentare.app', 'IMPORTS.tentare.app']) {
    for (const path of ['/', '/precios', '/ayuda/empezar', '/estudios/ejemplo', '/sitemap.xml']) {
      assert.equal(destinoDeHostConCopia(host, path), urlDe(path), `${host}${path}`);
    }
    // Reservas, app del cliente, un tema importado (imports.tentare.app/<slug>/…), la API, Network y las verificaciones.
    for (const path of ['/reservar/ejemplo', '/portal/ejemplo', '/app', '/i/ejemplo', '/un-estudio', '/un-estudio/estilos/tema.css', '/api/stripe/webhook', '/tema-publicado/un-estudio', '/.well-known/x', '/network']) {
      assert.equal(destinoDeHostConCopia(host, path), null, `${host}${path}`);
    }
  }
  // La sesión se guarda por host: mover el panel de dashboard cerraría la de quien lo use ahí.
  for (const path of ['/dashboard', '/clientas/abc', '/login', '/crear-estudio', '/clave-nueva', '/network/reanudar', '/manager/agenda']) {
    assert.equal(destinoDeHostConCopia('imports.tentare.app', path), `https://admin.tentare.app${path}`, path);
    assert.equal(destinoDeHostConCopia('dashboard.tentare.app', path), null, path);
  }
  for (const host of ['www.tentare.app', 'admin.tentare.app', 'dashboard.tentare.app.evil.invalid', 'localhost']) {
    assert.equal(destinoDeHostConCopia(host, '/dashboard'), null, host);
  }
});
