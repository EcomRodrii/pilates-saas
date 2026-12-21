import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desenlaceParaChat, mensajePagoResultado } from './pago-resultado.ts';

const clase = { sesionId: 's', tipoId: 't', tipo: 'Reformer', inicioISO: '2027-01-11T17:00:00.000Z', ubicacion: 'Sala 1' };

test('pago tardío sin plaza: NO hay confirmación; se dice que el estudio lo revisa y que no se cobra otra vez', () => {
  const d = desenlaceParaChat({ destino: { tipo: 'compensada', motivo: 'SIN_PLAZA' }, reservaDeEstePagoConfirmada: false });
  const m = mensajePagoResultado(d, clase)!;
  assert.equal(d.tipo, 'sin-plaza');
  assert.doesNotMatch(m, /reserva confirmada|✅/i);
  assert.match(m, /NO hemos podido confirmar tu plaza/);
  assert.match(m, /devolverte el importe/);
  assert.match(m, /No se te cobrará nada más/);
});

test('pagó pero la clase se llenó y quedó en espera: lo dice sin llamarlo plaza', () => {
  const m = mensajePagoResultado(desenlaceParaChat({ destino: { tipo: 'compensada', motivo: 'EN_ESPERA' }, reservaDeEstePagoConfirmada: false }), clase)!;
  assert.match(m, /SIN plaza todavía/);
  assert.doesNotMatch(m, /✅/);
});

test('el motor dice «reservada» pero la reserva de este pago no está confirmada en la base: no se confirma', () => {
  const d = desenlaceParaChat({ destino: { tipo: 'reservada' }, reservaDeEstePagoConfirmada: false });
  assert.equal(d.tipo, 'sin-plaza');
});

test('reservada y confirmada en la base: «Pago recibido y reserva confirmada» con fecha, hora y ubicación', () => {
  const m = mensajePagoResultado(desenlaceParaChat({ destino: { tipo: 'reservada' }, reservaDeEstePagoConfirmada: true }), clase)!;
  assert.match(m, /reserva confirmada/);
  assert.match(m, /Sala 1/);
  assert.match(m, /18:00/); // 17:00Z = 18:00 en Madrid (enero)
});

test('un reintento pendiente no manda nada todavía (el barrido lo resolverá)', () => {
  assert.equal(mensajePagoResultado(desenlaceParaChat({ destino: { tipo: 'reintentar' }, reservaDeEstePagoConfirmada: false }), clase), null);
});

test('una compensación por «ya tenía plaza» o «pagado sin usar» tampoco confirma nada', () => {
  for (const motivo of ['YA_TENIA_RESERVA', 'PAGADO_SIN_USAR', 'CLASE_CERRADA', 'ERROR']) {
    const d = desenlaceParaChat({ destino: { tipo: 'compensada', motivo }, reservaDeEstePagoConfirmada: true });
    assert.equal(d.tipo, 'sin-plaza', motivo);
  }
});
