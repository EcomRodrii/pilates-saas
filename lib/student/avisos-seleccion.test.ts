import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hayPushElegido } from './avisos-seleccion.ts';

const apagadas = ['reservas', 'clases', 'pagos', 'mensajeria', 'sistema', 'red', 'decisiones', 'sustituciones', 'marketing']
  .map((category) => ({ category, push: false, pushEventos: {} as Record<string, boolean> }));

test('dispositivo autorizado con todos los tipos silenciados no significa que recibirá avisos', () => {
  assert.equal(hayPushElegido(apagadas), false);
  assert.equal(hayPushElegido(apagadas.map((p) => p.category === 'red' ? { ...p, push: true } : p)), false, 'Network no es un aviso de la app cliente');
});
test('una excepción encendida sí permite recibir ese aviso aunque la categoría esté apagada', () => {
  const prefs = apagadas.map((p) => p.category === 'mensajeria' ? { ...p, pushEventos: { 'evento.que.no.existe': true } } : p);
  // Un tipo desconocido no deshace el silencio elegido.
  assert.equal(hayPushElegido(prefs), false, 'un tipo desconocido no habilita los avisos');
  assert.equal(hayPushElegido(apagadas.map((p) => p.category === 'reservas' ? { ...p, pushEventos: { 'reserva.confirmada': true } } : p)), true);
});
test('sin preferencias guardadas se respetan los valores por defecto del motor', () => {
  assert.equal(hayPushElegido([]), true);
});
