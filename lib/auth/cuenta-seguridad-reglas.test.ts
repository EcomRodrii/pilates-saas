import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nivelSeguridad, pasosSeguridad, textoActividad } from './cuenta-seguridad-reglas.ts';

test('sin verificación en dos pasos el nivel es bajo, aunque tenga Google', () => {
  assert.equal(nivelSeguridad(pasosSeguridad({ dosPasos: false, google: true })), 'bajo');
});

test('con dos pasos es medio; con los dos, alto', () => {
  assert.equal(nivelSeguridad(pasosSeguridad({ dosPasos: true, google: false })), 'medio');
  assert.equal(nivelSeguridad(pasosSeguridad({ dosPasos: true, google: true })), 'alto');
});

test('la actividad se dice en cristiano, con el proveedor si lo hay', () => {
  assert.equal(textoActividad({ tipo: 'contrasena_cambiada', detalle: null }), 'Contraseña cambiada');
  assert.equal(textoActividad({ tipo: 'metodo_conectado', detalle: 'google' }), 'Método de acceso conectado: Google');
});
