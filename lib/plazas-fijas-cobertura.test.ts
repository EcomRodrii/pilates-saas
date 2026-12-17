import test from 'node:test';
import assert from 'node:assert/strict';
import { coberturaPlazaFija, diaSemanaDe, fechasDeLaPlaza, fraseCobertura } from './plazas-fijas-cobertura.ts';

const corta = (iso: string) => iso.split('-').reverse().join('/');
const viernes = ['2026-12-18', '2026-12-25', '2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05', '2027-02-12'];
const ses = (fecha: string, tipoClaseId = 'reformer', salaId = 's1', hora = '21:00') => ({ fecha, hora, salaId, tipoClaseId, cancelada: false });
const fija = { diaSemana: 5, hora: '21:00', salaId: 's1', tipoClaseId: 'reformer' as string | null };

test('el caso de producción: 9 viernes, la fija llega al 17 de enero', () => {
  const c = coberturaPlazaFija(viernes, '2027-01-17');
  assert.deepEqual(c, { enCalendario: 9, cubiertas: 5, fuera: 4 });
  assert.equal(fraseCobertura(c, '2027-01-17', corta),
    'Tu clase fija llega hasta el 17/01/2027: 5 clases del calendario. Las 4 siguientes no entran en ella: pregunta a tu estudio para ampliarla.');
});

test('no cuenta otra clase de la misma sala y hora en otro día ni de otro tipo', () => {
  assert.equal(diaSemanaDe('2026-12-18'), 5);
  const sesiones = [...viernes.slice(0, 5).map((f) => ses(f)), ses('2026-12-21', 'yoga'), ses('2026-12-19', 'reformer'), ses('2026-12-25', 'yoga')];
  const fechas = fechasDeLaPlaza(fija, sesiones);
  assert.deepEqual(fechas, viernes.slice(0, 5));
  assert.equal(coberturaPlazaFija(fechas, null).enCalendario, 5);
});

test('canceladas, otra sala y otra hora quedan fuera; una fija sin tipo admite cualquiera', () => {
  const sesiones = [ses('2026-12-18'), { ...ses('2026-12-25'), cancelada: true }, ses('2027-01-01', 'reformer', 's2'), ses('2027-01-08', 'reformer', 's1', '20:00'), ses('2027-01-15', 'yoga')];
  assert.deepEqual(fechasDeLaPlaza(fija, sesiones), ['2026-12-18']);
  assert.deepEqual(fechasDeLaPlaza({ ...fija, tipoClaseId: null }, sesiones), ['2026-12-18', '2027-01-15']);
});

test('sin nada fuera, una sola cifra; singular y calendario vacío', () => {
  const f = fraseCobertura(coberturaPlazaFija(viernes.slice(0, 3), '2027-01-17'), '2027-01-17', corta)!;
  assert.match(f, /^3 clases en el calendario dentro de las fechas/);
  assert.match(fraseCobertura({ enCalendario: 2, cubiertas: 1, fuera: 1 }, '2027-01-17', corta)!, /La 1 siguiente no entra/);
  assert.equal(fraseCobertura({ enCalendario: 0, cubiertas: 0, fuera: 0 }, null, corta), null);
});

test('en el panel habla de ella, no de «tu»', () => {
  const f = fraseCobertura(coberturaPlazaFija(viernes, '2027-01-17'), '2027-01-17', corta, 'estudio')!;
  assert.match(f, /^Su clase fija llega hasta el 17\/01\/2027: 5 clases/);
  assert.match(f, /amplía sus fechas/);
});
