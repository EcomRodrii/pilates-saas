import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nivelSeguridad, pasosSeguridad, textoActividad, motivoNoCerrar } from './cuenta-seguridad-reglas.ts';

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

test('desde la lista no se cierra la sesión propia', () => {
  const propia = '11111111-1111-4111-8111-11111111111a';
  assert.equal(motivoNoCerrar('22222222-2222-4222-8222-222222222222', propia), null);
  assert.match(motivoNoCerrar(propia, propia)!, /Cerrar sesión/);
  assert.match(motivoNoCerrar(propia.toUpperCase(), propia)!, /Cerrar sesión/);
  assert.ok(motivoNoCerrar(null, propia));
  assert.ok(motivoNoCerrar('no-es-un-id', propia));
});
