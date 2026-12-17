import test from 'node:test';
import assert from 'node:assert/strict';
import { coberturaPlazaFija, fraseCobertura } from './plazas-fijas-cobertura.ts';

const corta = (iso: string) => iso.split('-').reverse().join('/');
const viernes = ['2026-12-18', '2026-12-25', '2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05', '2027-02-12'];

test('el caso de producción: 9 viernes en el calendario, la cuota llega al 17 de enero', () => {
  const c = coberturaPlazaFija(viernes, '2027-01-17');
  assert.deepEqual(c, { enCalendario: 9, cubiertas: 5, fuera: 4 });
  assert.equal(fraseCobertura(c, '2027-01-17', corta),
    '5 clases cubiertas hasta el 17/01/2027. Las 4 siguientes del calendario quedan fuera: renueva la cuota para seguir.');
});

test('sin fecha de fin o sin nada fuera, una sola cifra y sin pedir renovar', () => {
  assert.equal(coberturaPlazaFija(viernes, null).fuera, 0);
  const f = fraseCobertura(coberturaPlazaFija(viernes.slice(0, 3), '2027-01-17'), '2027-01-17', corta)!;
  assert.match(f, /^3 clases en el calendario/);
  assert.doesNotMatch(f, /renueva/);
});

test('singular, repetidas y calendario vacío', () => {
  assert.match(fraseCobertura({ enCalendario: 1, cubiertas: 1, fuera: 0 }, null, corta)!, /^1 clase en el calendario/);
  assert.match(fraseCobertura({ enCalendario: 2, cubiertas: 1, fuera: 1 }, '2027-01-17', corta)!, /^1 clase cubiertas|La 1 siguiente/);
  assert.equal(coberturaPlazaFija(['2027-01-01', '2027-01-01'], null).enCalendario, 1);
  assert.equal(fraseCobertura({ enCalendario: 0, cubiertas: 0, fuera: 0 }, null, corta), null);
});
