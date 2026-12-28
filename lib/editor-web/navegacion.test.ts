import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoApariencia, enlaceDelEditor, hrefEditor, paginaDe, retornoEditor, origenDe, SECCIONES_APP, estadoSinNext } from './navegacion.ts';

test('navegar conserva la guardia propia y no copia las marcas internas de Next ni muta el historial previo', () => {
  const previo = { __NA: true, _N: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['arbol'], editorConCambios: true, propio: { seccion: 'inicio' } };
  assert.deepEqual(estadoSinNext(previo), { editorConCambios: true, propio: { seccion: 'inicio' } });
  assert.equal(previo.__NA, true);
  assert.equal(previo._N, true);
  assert.deepEqual(previo.__PRIVATE_NEXTJS_INTERNALS_TREE, ['arbol']);
  assert.deepEqual(estadoSinNext(null), {});
});

test('todos los pasos antiguos llegan al modo App y conservan su sección', () => {
  for (const paso of SECCIONES_APP) {
    const url = new URL(destinoApariencia(paso), 'https://tentare.test');
    assert.equal(url.pathname, '/configuracion/editor-web');
    assert.equal(url.searchParams.get('pagina'), 'app');
    assert.equal(url.searchParams.get('seccion'), paso);
    assert.equal(url.searchParams.get('volver'), 'app');
  }
  assert.equal(destinoApariencia(['entrada', 'fotos']), destinoApariencia(undefined));
});

test('los tres modos tienen URL y retorno explícitos sin aceptar un destino externo', () => {
  for (const modo of ['app', 'widgets', 'reservas'] as const) {
    const url = new URL(hrefEditor(modo, undefined, 'app'), 'https://tentare.test');
    assert.equal(paginaDe(url.searchParams.get('pagina')), modo);
    assert.equal(retornoEditor(origenDe(url.searchParams.get('volver'), modo)), '/configuracion?tab=marca');
  }
  assert.equal(retornoEditor(origenDe('https://otro.test', 'reservas')), '/configuracion?tab=web');
});

test('un enlace a otro editor se convierte en cambio de modo; los externos no', () => {
  const o = 'https://tentare.test';
  assert.deepEqual(enlaceDelEditor('/configuracion/apariencia?paso=letra', o), { pagina: 'app', seccion: 'letra' });
  assert.deepEqual(enlaceDelEditor('/configuracion?tab=marca&abrir=contenido-de-tu-app', o), { pagina: 'app', seccion: 'inicio' });
  assert.deepEqual(enlaceDelEditor('/configuracion?abrir=widgets', o), { pagina: 'widgets' });
  for (const href of ['https://otro.test/configuracion/apariencia', '//otro.test/configuracion/apariencia', 'javascript:alert(1)', '/equipo', '/configuracion?abrir=widgets&vista=resultados']) {
    assert.equal(enlaceDelEditor(href, o), null, href);
  }
});
