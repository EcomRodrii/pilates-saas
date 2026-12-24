import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frasesBajaPreaviso, fechaLarga, resumenBajaConfirmada, type BajaPreaviso } from './baja-preaviso-textos.ts';
import { cabeceraBajaAlFinal } from './baja-preaviso-textos.ts';
import { SIN_COBROS_NUEVOS, textoCobrosAlCancelar } from '../billing/texto-cancelar-cuota.ts';

const dentro: BajaPreaviso = { aplica: true, preavisoDias: 7, enPlazo: true, siguienteCobro: '2027-02-01', fechaLimite: '2027-01-25', fechaEfectiva: '2027-01-31', ultimoCobro: '2027-01-01' };
const fuera: BajaPreaviso = { ...dentro, enPlazo: false, fechaEfectiva: '2027-02-28', ultimoCobro: '2027-02-01' };

test('en plazo: dice el límite, la fecha efectiva y que el último cobro ya está hecho', () => {
  const t = frasesBajaPreaviso(dentro).join(' ');
  assert.match(t, /Entra en plazo/);
  assert.match(t, /25 de enero de 2027/);
  assert.match(t, /efectiva el 31 de enero de 2027/);
  assert.match(t, /no se cobra el siguiente/);
});

test('fuera de plazo: siguiente ciclo, un cobro más y sin segunda renovación', () => {
  const t = frasesBajaPreaviso(fuera).join(' ');
  assert.match(t, /Fuera de plazo/);
  assert.match(t, /se cobra una vez más el 1 de febrero de 2027/);
  assert.match(t, /efectiva el 28 de febrero de 2027/);
  assert.match(t, /Sin cobros extra ni segunda renovación/);
});

test('cobro pendiente se avisa; sin preaviso no hay frases', () => {
  assert.match(frasesBajaPreaviso({ ...dentro, cobroPendiente: true }).join(' '), /cobro pendiente/);
  assert.deepEqual(frasesBajaPreaviso({ aplica: false }), []);
});

test('fechas sin zona horaria y resumen', () => {
  assert.equal(fechaLarga('2027-03-01'), '1 de marzo de 2027');
  assert.match(resumenBajaConfirmada(fuera), /siguiente ciclo, fuera de plazo/);
  assert.doesNotMatch(resumenBajaConfirmada(dentro), /fuera de plazo/);
});

// I-039: la cabecera no puede decir una fecha y un cobro y las frases del preaviso otros.
const conRecibo = textoCobrosAlCancelar('MANTENER_CON_REINTENTOS', [{ importe: 69, conReintento: true, pagoEnMarcha: false }], 'al-final');
const cabecera = (vista: Parameters<typeof cabeceraBajaAlFinal>[0]['vista'], conPreaviso = true, cobros = SIN_COBROS_NUEVOS) =>
  cabeceraBajaAlFinal({ conPreaviso, vista, fechaFin: '2027-06-30', cobros, fecha: (i) => i });

test('fuera de plazo: fecha efectiva y ninguna promesa de no cobrar; los pendientes se siguen diciendo', () => {
  const vista = { aplica: true, enPlazo: false, fechaEfectiva: '2027-07-31', ultimoCobro: '2027-07-01' };
  assert.deepEqual(cabecera(vista), { hasta: '2027-07-31', cobros: '', calculada: true });
  const c = cabecera(vista, true, conRecibo);
  assert.ok(!c.cobros.includes(SIN_COBROS_NUEVOS) && c.cobros.includes('recibo pendiente'));
});

test('calculando: ni fecha ni promesa', () => {
  assert.deepEqual(cabecera(null), { hasta: null, cobros: '', calculada: false });
});

test('en plazo, y sin preaviso: como siempre', () => {
  assert.deepEqual(cabecera({ aplica: true, enPlazo: true, fechaEfectiva: '2027-06-30' }), { hasta: '2027-06-30', cobros: SIN_COBROS_NUEVOS, calculada: true });
  assert.deepEqual(cabecera(null, false, conRecibo), { hasta: '2027-06-30', cobros: conRecibo, calculada: true });
  assert.deepEqual(cabecera({ aplica: false }), { hasta: '2027-06-30', cobros: SIN_COBROS_NUEVOS, calculada: true });
});
