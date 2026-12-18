import test from 'node:test';
import assert from 'node:assert/strict';
import { plazaDeLaReserva } from './plaza-fija.ts';

// Datos ficticios. 2027-01-04 es lunes.
const clase = { fecha: '2027-01-04', hora: '10:00', sala: 'Sala A', tipoClaseId: 'reformer' };
const plaza = (id: string, sala: string, tipoClaseId: string | null) => ({ id, diaSemana: 1, hora: '10:00', sala, tipoClaseId });

test('dos grupos el mismo día y hora en salas distintas: solo el de la sala de la reserva', () => {
  const ps = [plaza('p-b', 'Sala B', 'reformer'), plaza('p-a', 'Sala A', 'reformer')];
  assert.equal(plazaDeLaReserva(ps, clase)?.id, 'p-a');
});

test('mismo día, hora y sala con actividades distintas: solo la de la actividad de la reserva', () => {
  const ps = [plaza('p-yoga', 'Sala A', 'yoga'), plaza('p-ref', 'Sala A', 'reformer')];
  assert.equal(plazaDeLaReserva(ps, clase)?.id, 'p-ref');
});

test('ambiguo (dos que casan) o ninguna: null, no se elige la primera', () => {
  assert.equal(plazaDeLaReserva([plaza('p1', 'Sala A', null), plaza('p2', 'Sala A', 'reformer')], clase), null);
  assert.equal(plazaDeLaReserva([plaza('p-b', 'Sala B', 'reformer')], clase), null);
  assert.equal(plazaDeLaReserva([{ ...plaza('x', 'Sala A', 'reformer'), id: null }], clase), null);
});
