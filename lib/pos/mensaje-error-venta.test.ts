import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoDeErrorPg, mensajeErrorVenta } from './tipos.ts';

const frase = (m: string) => mensajeErrorVenta(codigoDeErrorPg(m));

test('el nombre sale entero, aunque lleve espacios', () => {
  assert.equal(frase('PLAN_INACTIVO:Mix 4'), '«Mix 4» no está a la venta ahora mismo. Quítalo del ticket.');
  assert.equal(frase('ARTICULO_INACTIVO:Calcetines altos'), '«Calcetines altos» está desactivado y no se puede vender.');
  assert.equal(frase('SIN_STOCK:Calcetines altos:1'), 'Solo queda 1 de «Calcetines altos».');
  assert.equal(frase('BONO_YA_EMPEZADO:Bono de 10 clases:3'), '«Bono de 10 clases» ya tiene 3 sesiones usadas: no se puede devolver desde aquí.');
  assert.match(frase('COMPRA_RENOVADA:Cuota: 2 días'), /^«Cuota: 2 días» tiene otro recibo de renovación/);
  assert.match(frase('COMPRA_CAMBIADA:Cuota: 2 días'), /^«Cuota: 2 días» se cambió después por otra cuota/);
});

test('con dos puntos en el nombre tampoco se corta', () => {
  assert.equal(frase('PLAN_INACTIVO:Mix: yoga y fuerza'), '«Mix: yoga y fuerza» no está a la venta ahora mismo. Quítalo del ticket.');
  assert.equal(frase('SIN_STOCK:Toalla: azul:0'), 'Solo quedan 0 de «Toalla: azul».');
});

test('los importes y los códigos sin datos siguen igual', () => {
  assert.equal(frase('EFECTIVO_INSUFICIENTE:50.00:69.00'), 'Con 50.00 € no llega: el total es 69.00 €.');
  assert.equal(frase('CARRITO_VACIO'), 'El ticket está vacío.');
  assert.equal(frase('un fallo cualquiera'), 'No se ha podido completar la operación. Inténtalo de nuevo.');
  assert.equal(codigoDeErrorPg('PLAN_INACTIVO:Mix 4\nCONTEXT: PL/pgSQL function'), 'PLAN_INACTIVO:Mix 4');
});
