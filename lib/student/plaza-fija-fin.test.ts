// Soporte, 1-ene-2027: plaza de los miércoles pedida «1 mes», que termina el 2-ene. El 1 la app y el panel la enseñaban como
// una clase fija de siempre y no había ninguna semana futura. Aquí, ese caso entero: antes, el último día y después.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoFinPlazaFija, finDePlazaFija, finDeSusPlazas, proyectarPlazasFijas, type PlazaFijaMin } from './plaza-fija.ts';
import { estadoTarjetaFija, FRASE_ACTIVA, FRASE_TEMPORAL } from './clase-fija-vista.ts';
import { resumenClaseFija } from './mi-plan-vista.ts';

const HASTA = '2027-01-02';
const plaza = (extra: Partial<PlazaFijaMin> = {}): PlazaFijaMin => ({
  id: 'pf', diaSemana: 3, horaInicio: '10:00', salaId: 's', tipoClaseId: 't', estado: 'ACTIVA',
  vigenciaDesde: '2026-12-02', vigenciaHasta: HASTA, pausaDesde: null, pausaHasta: null, ...extra,
} as PlazaFijaMin);
const miercoles = ['2027-01-13', '2027-01-20'].map((fecha) => ({ fecha, hora: '10:00', salaId: 's', tipoClaseId: 't', cancelada: false }));

test('el caso original, el 1-ene: sigue siendo suya, no tiene ninguna semana por delante y se dice que termina el 2', () => {
  const [vista] = proyectarPlazasFijas([plaza()], '2027-01-01', '15:00', miercoles as never);
  assert.equal(vista.proximaFecha, null);
  const tarjeta = estadoTarjetaFija({ ...vista, sinClase: false }, null, (f) => f);
  assert.equal(tarjeta.fin, avisoFinPlazaFija(HASTA, 'alumna'));
  assert.equal(tarjeta.frase, FRASE_TEMPORAL);
  assert.match(resumenClaseFija([{ ...vista, proximas: [] }], '2027-01-01')!.sub!, /Termina el sáb 2 ene, incluido: después no se te reserva/);
});

test('el último día aún vale; al día siguiente ya no es fija ni se enseña en la app', () => {
  assert.equal(finDePlazaFija(plaza(), HASTA), HASTA);
  assert.equal(proyectarPlazasFijas([plaza()], HASTA).length, 1);
  assert.equal(finDePlazaFija(plaza(), '2027-01-03'), null);
  assert.deepEqual(proyectarPlazasFijas([plaza()], '2027-01-03'), []);
});

test('sin fecha de fin no cambia nada', () => {
  const [vista] = proyectarPlazasFijas([plaza({ vigenciaHasta: null })], '2027-01-01', '00:00', miercoles as never);
  const tarjeta = estadoTarjetaFija(vista, null, (f) => f);
  assert.equal(tarjeta.fin, undefined);
  assert.equal(tarjeta.frase, FRASE_ACTIVA);
  assert.doesNotMatch(resumenClaseFija([{ ...vista, proximas: [] }], '2027-01-01')!.sub ?? '', /Termina/);
  assert.equal(finDePlazaFija(plaza({ vigenciaHasta: null }), '2030-01-01'), null);
});

test('en pausa y temporal: la pausa manda en el estado y el fin se sigue diciendo', () => {
  const [vista] = proyectarPlazasFijas([plaza({ estado: 'PAUSADA' })], '2027-01-01');
  const tarjeta = estadoTarjetaFija(vista, null, (f) => f);
  assert.equal(tarjeta.tono, 'pausa');
  assert.equal(tarjeta.fin, avisoFinPlazaFija(HASTA, 'alumna'));
});

test('varias plazas: solo «termina» la persona cuando terminan todas; una de baja no cuenta', () => {
  const indefinida = plaza({ vigenciaHasta: null });
  const otra = plaza({ vigenciaHasta: '2027-03-01' });
  assert.equal(finDeSusPlazas([plaza(), indefinida], '2027-01-01'), null);
  assert.equal(finDeSusPlazas([plaza(), otra], '2027-01-01'), '2027-03-01');
  assert.equal(finDeSusPlazas([plaza(), { ...indefinida, estado: 'BAJA' }], '2027-01-01'), HASTA);
});
