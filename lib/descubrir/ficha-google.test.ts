import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dondeEsta, horarioPorDias, mejorasDeFicha, preguntasFicha, resumenFicha, tarifasPublicas, tituloFicha } from './ficha-google.ts';

test('el horario va por días y en hora de Madrid', () => {
  const h = horarioPorDias([
    { inicio: '2026-12-14T23:30:00Z', nombre: 'Mat' },
    { inicio: '2026-12-14T08:00:00Z', nombre: 'Reformer' },
    { inicio: '2026-12-14T08:00:00Z', nombre: 'Reformer' },
  ]);
  assert.deepEqual(h.map((d) => d.dia), ['2026-12-14', '2026-12-15']);
  assert.equal(h[0].etiqueta, 'Lunes 14 de diciembre');
  assert.deepEqual(h[0].clases, [{ hora: '09:00', nombre: 'Reformer' }]);
  assert.equal(h[1].clases[0].hora, '00:30');
});

test('las tarifas son las que se pueden contratar', () => {
  const t = tarifasPublicas([
    { nombre: 'Cuota', precio: 60, tipo: 'MENSUAL', activo: true },
    { nombre: 'Bono 10', precio: 120, tipo: 'BONO', sesiones: 10, activo: true },
    { nombre: 'Prueba', precio: 5, tipo: 'PUNTUAL', activo: true, esPrueba: true },
    { nombre: 'Borrador', precio: 0, tipo: 'BONO', activo: true },
    { nombre: 'Retirada', precio: 40, tipo: 'MENSUAL', activo: false },
  ]);
  assert.deepEqual(t.map((x) => x.nombre), ['Cuota', 'Bono 10']);
  assert.match(t[0].precio, /60.*€ al mes/);
  assert.equal(t[1].detalle, '10 clases');
});

test('sin un dato no se escribe nada sobre él', () => {
  const vacio = { nombre: 'Estudio', direccion: null, ciudad: null, telefono: null, clases: [], tarifas: [] };
  assert.deepEqual(preguntasFicha(vacio).map((p) => p.q), ['¿Cómo reservo una clase en Estudio?']);
  assert.equal(tituloFicha(vacio), 'Estudio: horario, precios y reservas');
  assert.equal(resumenFicha(vacio), 'Estudio. Consulta el horario y reserva tu clase online.');
});

test('la ciudad no se repite si ya está en la dirección', () => {
  assert.equal(dondeEsta({ direccion: 'Calle Mayor 3, Polinyà.', ciudad: 'Polinyà' }), 'Calle Mayor 3, Polinyà');
  assert.equal(dondeEsta({ direccion: 'Calle Mayor 3', ciudad: 'Polinyà' }), 'Calle Mayor 3, Polinyà');
});

test('dice qué mejora la ficha', () => {
  assert.deepEqual(mejorasDeFicha({ descripcion: ' ', foto: null, telefono: '600' }), ['tu presentación', 'una portada']);
});
