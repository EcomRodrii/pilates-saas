import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escaparHtml, paginaImprimible, type DatosImpresion } from './firma-acuerdos-impresion.ts';

const base: DatosImpresion = {
  estudio: 'Pilates Centro', documento: 'Normas Reformer', clienta: 'Ana Pérez', firmadoEn: '10 dic 2026, 10:00',
  origen: 'app', hash: 'a'.repeat(64), texto: 'Uso correcto.', trazo: [[[100, 500], [900, 500]]],
};

test('escapa todo lo que viene de datos: nada de HTML ni scripts colados', () => {
  assert.equal(escaparHtml(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  const html = paginaImprimible({ ...base, clienta: '<script>x</script>', texto: '<b onclick=1>hola</b>', documento: '"><svg onload=1>', estudio: '<i>' });
  assert.ok(!html.includes('<script'), 'sin etiquetas script');
  assert.ok(!html.includes('<b onclick'), 'el texto va escapado');
  assert.ok(!html.includes('<svg onload'), 'el nombre del documento va escapado');
});

test('lleva el texto, el trazo, la huella y cómo se firmó; no la IP ni cuentas del equipo', () => {
  const html = paginaImprimible(base);
  assert.ok(html.includes('Uso correcto.') && html.includes('Ana Pérez') && html.includes('a'.repeat(64)));
  assert.ok(html.includes('<path d="M100 500L900 500"'), 'el trazo sale como SVG');
  assert.ok(html.includes('desde su app'));
  assert.ok(!/ip_hmac|user_agent|registrada_por/i.test(html));
  assert.ok(paginaImprimible({ ...base, origen: 'recepcion' }).includes('en recepción'));
  assert.ok(!paginaImprimible({ ...base, origen: null }).includes('<dt>Cómo</dt>'), 'sin origen conocido no se inventa');
});

test('trazo no válido: lo dice en vez de dejar un hueco', () => {
  assert.ok(paginaImprimible({ ...base, trazo: null }).includes('no se puede mostrar'));
});
