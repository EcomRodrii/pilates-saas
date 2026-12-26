import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIAS_PARA_RENOVAR_PLAZA_FIJA, textoPlazaFijaSinCuota, avisoClaseFijaSinCuota } from './plazas-fijas-sin-cuota.ts';

test('liberar: dice que se liberan, también las de estos días, y sin penalización', () => {
  const t = textoPlazaFijaSinCuota('LIBERAR', 'ahora');
  assert.match(t, /se liberan todas las clases/);
  assert.match(t, /también las de estos días/);
  assert.match(t, /sin penalización/);
});

test('liberar con baja programada: solo las de después del fin del periodo', () => {
  const t = textoPlazaFijaSinCuota('LIBERAR', 'al-final', '15 oct 2026');
  assert.match(t, /después del 15 oct 2026/);
  assert.doesNotMatch(t, /estos días/);
});

test('liberar con las dos opciones aún abiertas: dice qué pasa con cada una', () => {
  const t = textoPlazaFijaSinCuota('LIBERAR', 'elegir', '15 oct 2026');
  assert.match(t, /si le das de baja/);
  assert.match(t, /todas desde hoy si la cancelas ahora/);
});

test('mantener sin penalizar y como hasta ahora: conserva, no se le reservan nuevas, y no prometen lo que no hacen', () => {
  const sinCargo = textoPlazaFijaSinCuota('MANTENER_SIN_PENALIZAR', 'ahora');
  assert.match(sinCargo, /conserva las clases ya reservadas/);
  assert.match(sinCargo, /no se le cobra penalización/);
  assert.match(sinCargo, /No se le reservan clases nuevas/);

  const comoSiempre = textoPlazaFijaSinCuota('MANTENER', 'ahora');
  assert.match(comoSiempre, /conserva las clases ya reservadas/);
  assert.match(comoSiempre, /reglas de siempre/);
  assert.doesNotMatch(comoSiempre, /liber|penalización/);
});

test('AVISAR_Y_LIBERAR (de serie desde el 20-oct-2026): dice el aviso, el plazo para renovar y que no se cobra mientras', () => {
  const t = textoPlazaFijaSinCuota('AVISAR_Y_LIBERAR', 'ahora');
  assert.match(t, /Le avisamos/);
  assert.match(t, new RegExp(`${DIAS_PARA_RENOVAR_PLAZA_FIJA} días`));
  assert.match(t, /sin penalización/);
  assert.match(t, /no se le cobra/);
});

test('cuota repartida: la baja al final del periodo termina la clase fija; cancelar ahora la guarda', () => {
  const t = textoPlazaFijaSinCuota('AVISAR_Y_LIBERAR', 'elegir', '30 abr 2027', true);
  assert.match(t, /al final del periodo, su clase fija termina el 30 abr 2027/);
  assert.match(t, /Si la cancelas ahora, su clase fija se guarda/);
  assert.equal(textoPlazaFijaSinCuota('MANTENER', 'ahora', null, true), textoPlazaFijaSinCuota('MANTENER', 'ahora'));
});

test('cuota repartida con la baja ya programada: la clase fija termina en esa fecha', () => {
  assert.equal(textoPlazaFijaSinCuota('MANTENER', 'al-final', '30 abr 2027', true), 'Su clase fija termina el 30 abr 2027, con la cuota.');
});

test('el aviso de clase fija sin cuota no adelanta el fin con una baja programada', () => {
  const conBaja = avisoClaseFijaSinCuota({ liberarDesde: '16 abr', vigenteHasta: '30 abr' });
  assert.equal(conBaja.hasta, '30 abr');
  assert.match(conBaja.cierre, /antes del 16 abr/);
  assert.doesNotMatch(conBaja.cierre, /ya no está activo/);
  const sinCuota = avisoClaseFijaSinCuota({ liberarDesde: '16 abr', vigenteHasta: null });
  assert.equal(sinCuota.hasta, '16 abr');
  assert.match(sinCuota.cierre, /ya no está activo/);
});
