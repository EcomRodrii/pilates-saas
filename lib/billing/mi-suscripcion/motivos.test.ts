import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ayudaDeBaja, motivoDeBaja } from './motivos.ts';

test('un motivo desconocido o sin elegir cuenta como «prefiero no responder»', () => {
  assert.equal(motivoDeBaja('precio').codigo, 'precio');
  for (const v of [undefined, '', 'texto libre con datos', 3]) assert.equal(motivoDeBaja(v).codigo, 'sin_respuesta');
});

test('la ayuda por motivo no ofrece el anual a quien no puede pasarse, ni descuentos a nadie', () => {
  assert.match(ayudaDeBaja('precio', { cambiarAAnual: true })!, /anual/);
  assert.doesNotMatch(ayudaDeBaja('precio', { cambiarAAnual: false })!, /anual/);
  assert.match(ayudaDeBaja('precio', { cambiarAAnual: false, esCadena: true })!, /sede principal/);
  assert.equal(ayudaDeBaja('sin_respuesta', { cambiarAAnual: true }), null);
  assert.equal(ayudaDeBaja('', { cambiarAAnual: true }), null);
  for (const c of ['precio', 'falta_funcion', 'dificil', 'otra_herramienta', 'cierro']) {
    assert.doesNotMatch(ayudaDeBaja(c, { cambiarAAnual: true })!, /descuento|gratis|pausa/i);
  }
});
