import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiarDia, falloDelHorario, formAHorario, horarioAForm } from './horario-semana.ts';

const SEMANA = [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
  diaSemana, abierto: diaSemana !== 0,
  horaApertura: diaSemana === 0 ? null : diaSemana === 6 ? '10:00:00' : '07:30:00', horaCierre: diaSemana === 0 ? null : '21:00:00',
}));

test('de la base al formulario y vuelta: el domingo de la base (0) es el último día, y no cambia nada', () => {
  const form = horarioAForm(SEMANA);
  assert.deepEqual(form['0'], { abierto: true, horaApertura: '07:30', horaCierre: '21:00' });
  assert.equal(form['5'].horaApertura, '10:00');
  assert.equal(form['6'].abierto, false);
  assert.deepEqual(formAHorario(form).sort((a, b) => a.diaSemana - b.diaSemana), SEMANA);
});

test('sin nada guardado, el horario de serie', () => {
  assert.deepEqual(horarioAForm(undefined)['3'], { abierto: true, horaApertura: '08:00', horaCierre: '22:00' });
});

test('cerrar antes de abrir no se guarda, y dice qué día es; en un día cerrado da igual', () => {
  const form = horarioAForm(SEMANA);
  assert.equal(falloDelHorario(form), null);
  form['2'] = { ...form['2'], horaCierre: '07:00' };
  assert.equal(falloDelHorario(form), 'Miércoles: la hora de cierre tiene que ser posterior a la de apertura.');
  form['2'] = { ...form['2'], abierto: false };
  assert.equal(falloDelHorario(form), null);
  form['4'] = { ...form['4'], horaApertura: '' };
  assert.match(falloDelHorario(form)!, /^Viernes/);
});

test('copiar un día no enlaza las filas: cambiar una no toca la otra', () => {
  const form = copiarDia(horarioAForm(SEMANA), 5, [0, 1]);
  assert.equal(form['0'].horaApertura, '10:00');
  assert.notEqual(form['0'], form['1']);
  assert.equal(form['2'].horaApertura, '07:30');
});
