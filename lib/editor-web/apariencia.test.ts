import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THEME } from '../theme-schema.ts';
import { borradorDe, camposApp, type Borrador } from './apariencia.ts';
import { crearHistorial, registrar, deshacer } from './borrador.ts';

test('editar App conserva preferencias ajenas y publica únicamente los campos cambiados', () => {
  for (const primary of ['#245C42', '#FF0048', '#2858AD']) {
    const publicado = { ...DEFAULT_THEME, primary, appAlumnaServidor: 1 as const, logoUrl: '/logo-propio.svg', faviconUrl: '/icono.png', reservarTitular: 'Mi horario', appAlumna: { estilo: 'rubor' as const, tipografia: 'geometrica' as const, marca: 'fiel' as const, boton: 'propio' as const, botonColor: '#FFD1DE', acento: '#000000', encuadre: 'arriba' as const } };
    const original = JSON.stringify(publicado);
    const inicial = borradorDe(publicado);
    const h = registrar<Borrador>(crearHistorial(inicial), { ...inicial, app: { ...inicial.app, tipografia: 'serena' } });
    assert.deepEqual(camposApp(publicado, h.presente), { appAlumna: { ...inicial.app, tipografia: 'serena' } });
    assert.deepEqual(camposApp(publicado, deshacer(h).presente), {});
    assert.deepEqual(camposApp(publicado, { ...inicial, primary: '#17452F' }), { primary: '#17452F' });
    assert.equal(JSON.stringify(publicado), original);
    assert.equal(h.presente.app.botonColor, '#FFD1DE');
    assert.equal(h.presente.app.acento, '#000000');
    assert.equal(h.presente.app.encuadre, 'arriba');
  }
});
