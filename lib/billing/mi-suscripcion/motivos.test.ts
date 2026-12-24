import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ayudaDeBaja, motivoDeBaja } from './motivos.ts';

test('un motivo desconocido o sin elegir cuenta como «prefiero no responder»', () => {
  assert.equal(motivoDeBaja('precio').codigo, 'precio');
  for (const v of [undefined, '', 'texto libre con datos', 3]) assert.equal(motivoDeBaja(v).codigo, 'sin_respuesta');
});

test('la ayuda por motivo no promete cambios que no se pueden hacer, ni descuentos', () => {
  assert.match(ayudaDeBaja('precio', { cambiarAAnual: true, plan: 'ESTUDIO' })!, /anual.*bajar de plan/);
  assert.match(ayudaDeBaja('precio', { cambiarAAnual: false, plan: 'ESTUDIO' })!, /bajar de plan/);
  // El plan más barato no tiene a dónde bajar.
  assert.doesNotMatch(ayudaDeBaja('precio', { cambiarAAnual: true, plan: 'BASE' })!, /bajar/);
  assert.equal(ayudaDeBaja('precio', { cambiarAAnual: false, plan: 'BASE' }), null);
  assert.equal(ayudaDeBaja('precio', { cambiarAAnual: false, plan: 'ESTUDIO', impago: true }), null);
  assert.equal(ayudaDeBaja('precio', { cambiarAAnual: false, plan: 'CADENA', esCadena: true }), null);
  assert.equal(ayudaDeBaja('sin_respuesta', { cambiarAAnual: true }), null);
  assert.equal(ayudaDeBaja('', { cambiarAAnual: true }), null);
  for (const c of ['precio', 'falta_funcion', 'dificil', 'otra_herramienta', 'cierro']) {
    assert.doesNotMatch(ayudaDeBaja(c, { cambiarAAnual: true, plan: 'ESTUDIO' })!, /descuento|gratis|pausa/i);
  }
});
