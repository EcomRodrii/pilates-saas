import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NECESIDADES, necesidadesElegidas, tarjetaDePlan } from './bienvenida.ts';
import { PLAN_ENTITLEMENTS, PLAN_INFO, precioAnual } from '../billing/entitlements.ts';
import { TRIAL_DIAS } from '../billing/trial.ts';
import { GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES } from '../landing/founding-gratis.ts';

test('Founding gratis: dice el tope, el aviso y lo que cuesta después', () => {
  const t = tarjetaDePlan('BASE', { gratis: true });
  assert.equal(t.precio, 'Gratis');
  assert.ok(t.incluye.some((l) => l.includes(String(GRATIS_RESERVAS_MES))));
  assert.match(t.pie, new RegExp(`${GRATIS_MARGEN_DIAS} días`));
  assert.match(t.pie, new RegExp(`${PLAN_INFO.BASE.precioMes} €/mes`));
});

test('Founding con días de prueba: no promete que sea gratis para siempre', () => {
  const t = tarjetaDePlan('BASE', { gratis: false });
  assert.equal(t.precio, `${TRIAL_DIAS} días gratis`);
  assert.ok(!t.incluye.some((l) => l.includes(String(GRATIS_RESERVAS_MES))));
  assert.match(t.pie, new RegExp(`Después, ${PLAN_INFO.BASE.precioMes} €/mes`));
});

test('los de pago enseñan el precio y los topes de donde se cobran', () => {
  for (const plan of ['ESTUDIO', 'CADENA'] as const) {
    const t = tarjetaDePlan(plan, { gratis: true });
    assert.equal(t.precio, `${PLAN_INFO[plan].precioMes} €/mes`);
    assert.ok(t.incluye.some((l) => l.includes(String(PLAN_ENTITLEMENTS[plan].consultasAsistenteMes))));
  }
});

test('con el pago por confirmar, lo dice: nadie cree que ya está hecho', () => {
  assert.match(tarjetaDePlan('ESTUDIO', { gratis: true, porPagar: true }).pie, /Todavía no se te cobra nada/);
  assert.doesNotMatch(tarjetaDePlan('ESTUDIO', { gratis: true }).pie, /Todavía no/);
});

test('elegido por años, enseña lo que se cobra cada año', () => {
  assert.equal(tarjetaDePlan('ESTUDIO', { gratis: true, intervalo: 'anual' }).precio, `${precioAnual(PLAN_INFO.ESTUDIO.precioMes)} €/año`);
});

test('las diez ideas, sin repetir; de lo guardado solo vale lo que está en la lista', () => {
  assert.equal(new Set(NECESIDADES).size, 10);
  assert.deepEqual(necesidadesElegidas(['Jubilar el Excel', 'otra cosa', 'Organizar mis clases']).sort(), ['Jubilar el Excel', 'Organizar mis clases'].sort());
  assert.deepEqual(necesidadesElegidas(null), []);
});
