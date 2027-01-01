import { test } from 'node:test';
import assert from 'node:assert/strict';
import { misReservasVisible } from './mis-reservas.ts';
import { leerDocumentoBio, paraPublicar } from './documento.ts';

const horario = (config?: unknown) => [{ id: 'h', kind: 'sistema', sistemaId: 'reservarHorario', config }];

test('«Mis reservas» solo se anuncia si la página de reservas tiene esa pestaña', () => {
  assert.equal(misReservasVisible([]), true);
  assert.equal(misReservasVisible(horario()), true);
  assert.equal(misReservasVisible(horario({ mostrarMisReservas: false })), false);
  const [bloque] = horario({ mostrarMisReservas: false });
  assert.equal(misReservasVisible({ bloques: { h: bloque }, orden: ['h'] }), false);
});

test('título, texto, pregunta y fecha de fin sobreviven a guardar y publicar', () => {
  const doc = leerDocumentoBio(JSON.parse(JSON.stringify({ bloques: [
    { id: 't', tipo: 'titulo', titulo: 'Empieza aquí' },
    { id: 'x', tipo: 'texto', texto: 'Trae calcetines', hasta: '2999-12-31' },
    { id: 'q', tipo: 'pregunta', titulo: '¿Hay duchas?', texto: 'Sí' },
    { id: 'v', tipo: 'texto', texto: 'Promo pasada', hasta: '2020-01-01' },
  ] })));
  assert.deepEqual(paraPublicar(doc).bloques.map((b) => b.id), ['t', 'x', 'q']);
  assert.deepEqual(paraPublicar(leerDocumentoBio(doc)).bloques, paraPublicar(doc).bloques);
});
