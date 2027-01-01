// Una renovación de cuota vence el primer día de su ciclo nuevo; `fecha_fin` es el último día (incluido) del viejo.
// Los recibos anteriores a ene-2027 vencen ese último día: todo lo que lee el vencimiento admite las dos formas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { primerDiaDeCobro } from './renovacion-adoptable.ts';
import { yaRenovadaDebiendoElAlta, idRenovacionConAltaPendiente } from './renovacion-con-alta-pendiente.ts';
import { finAnteriorDeAlineacion } from './prorrateo.ts';
import { finDeEntregaAlineacion, idReciboAlineacion } from './alineacion-dia1.ts';
import { mesDeLaCuota } from '../cobros/cuotas-del-mes.ts';

const r = (id: string, venc: string) => ({ id, socioId: 'a', suscripcionId: 'sus-a', estado: 'PENDIENTE', importe: 50, fechaVencimiento: venc, esRenovacion: true });

test('día siguiente al fin: fin de año, febrero, cambios de hora y fin a mitad de mes', () => {
  for (const [fin, vence] of [
    ['2026-12-31', '2027-01-01'], ['2027-02-28', '2027-03-01'], ['2028-02-28', '2028-02-29'],
    ['2027-03-27', '2027-03-28'], ['2027-10-30', '2027-10-31'], ['2027-01-14', '2027-01-15'],
  ]) assert.equal(primerDiaDeCobro(fin), vence);
});

test('con «cobrar el día 1», el recibo viejo y el nuevo del mismo ciclo son del mismo mes', () => {
  for (const meses of [1, 3, 6, 12]) {
    assert.equal(mesDeLaCuota(r('x', '2027-01-01'), true, meses), mesDeLaCuota(r('x', '2026-12-31'), true, meses), `${meses} meses`);
  }
  assert.equal(mesDeLaCuota(r('x', '2027-01-01'), true), '2027-01');
});

test('sin «cobrar el día 1», el recibo nuevo cae en el mes en que empieza el ciclo', () => {
  assert.equal(mesDeLaCuota(r('x', '2027-01-01'), false), '2027-01');
  assert.equal(mesDeLaCuota(r('x', '2027-01-15'), false), '2027-01');
});

test('el parcial de alinear al día 1 se calcula desde el fin viejo, no desde el vencimiento', () => {
  // Fin el penúltimo día del mes: sumar un día más al vencimiento nuevo se habría ido a febrero.
  const id = idReciboAlineacion('sus-a', '2026-12-30');
  for (const venc of ['2026-12-30', '2026-12-31']) {
    assert.equal(finDeEntregaAlineacion(finAnteriorDeAlineacion(id, venc), '2026-12-31'), '2026-12-31');
    assert.equal(mesDeLaCuota(r(id, venc), false), '2026-12');
  }
});

test('la renovación «debiendo el alta» de este periodo se reconoce con cualquiera de las dos fechas', () => {
  const id = idRenovacionConAltaPendiente('sus-a', '2026-12');
  for (const venc of ['2026-12-31', '2027-01-01']) {
    assert.equal(yaRenovadaDebiendoElAlta([{ id, fechaVencimiento: venc }], '2026-12-31', '2027-01'), true, venc);
  }
  // La del ciclo anterior no cuenta para este.
  assert.equal(yaRenovadaDebiendoElAlta([{ id, fechaVencimiento: '2026-12-01' }], '2026-12-31', '2027-01'), false);
});

test('los tres sitios que crean la renovación usan el primer día del ciclo', () => {
  const leer = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(leer('../inngest/renovaciones.ts'), /fecha_vencimiento: primerDiaDeCobro\(sus\.fecha_fin as string\)/);
  assert.match(leer('../studio-context.tsx'), /fechaVencimiento: primerDiaDeCobro\(sus\.fechaFin\.slice\(0, 10\)\)/);
  assert.match(leer('../../app/api/public/renovar-plan/route.ts'), /cicloEsMensual && sus\.fecha_fin \? primerDiaDeCobro\(sus\.fecha_fin\) : sus\.fecha_fin \?\? hoy/);
});
