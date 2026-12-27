import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desenlaceDeCancelacion, type ReservaCancelada } from './desenlace-cancelacion.ts';

const base: ReservaCancelada = {
  estado: 'CANCELADA', cancelada_tardia: false, cancelada_motivo: null, gasta_clase_cuota: false,
  cuota_suscripcion_id: null, bono_suscripcion_id: null, bono_consumo_rastreado: true,
  bono_devuelto_en: null, bono_devolucion_debida_en: null,
};
const sin = { claseCancelada: false, recuperacionSinDevolver: false, teniaPlaza: true };
const de = (r: Partial<ReservaCancelada>, p: Partial<typeof sin> = {}) => desenlaceDeCancelacion({ ...base, ...r }, { ...sin, ...p });

test('cuota repartida: a tiempo vuelve; tarde con la regla de la tarifa, no', () => {
  assert.equal(de({ cuota_suscripcion_id: 's' }), 'Sesión devuelta a su cuota · a tiempo');
  assert.equal(de({ cuota_suscripcion_id: 's', gasta_clase_cuota: true, cancelada_tardia: true }), 'Sesión no devuelta: cuenta en su cuota · fuera de plazo');
  assert.equal(de({ cuota_suscripcion_id: 's', cancelada_tardia: true }), 'Sesión devuelta a su cuota · fuera de plazo');
});

test('el motivo solo si consta: con la clase anulada y sin marca no se sabe quién canceló', () => {
  const anulada = { claseCancelada: true };
  assert.equal(de({ cuota_suscripcion_id: 's', gasta_clase_cuota: true, cancelada_tardia: true }, anulada), 'No cuenta en su cuota: la clase está cancelada');
  assert.equal(de({ bono_suscripcion_id: 'b', cancelada_tardia: true }, anulada), 'Sesión no devuelta al bono');
  assert.equal(de({ cancelada_tardia: true }, anulada), null);
  assert.equal(de({ cuota_suscripcion_id: 's', cancelada_tardia: true, cancelada_motivo: 'cierre_centro' }, anulada), 'Sesión devuelta a su cuota · cierre del centro');
});

test('bono: devuelta, pendiente y no devuelta', () => {
  const bono = { bono_suscripcion_id: 'b' };
  assert.equal(de({ ...bono, bono_devuelto_en: '2026-12-01' }), 'Sesión devuelta al bono · a tiempo');
  assert.equal(de({ ...bono, bono_devolucion_debida_en: '2026-12-01' }), 'Devolución al bono pendiente · a tiempo');
  assert.equal(de({ ...bono, cancelada_tardia: true }), 'Sesión no devuelta al bono · fuera de plazo');
});

test('recuperación que se quedó gastada, y quien estaba en lista de espera', () => {
  assert.equal(de({ cancelada_tardia: true }, { recuperacionSinDevolver: true }), 'Recuperación no devuelta · fuera de plazo');
  assert.equal(de({}, { teniaPlaza: false }), 'No tenía plaza: no gastó ninguna sesión');
});

test('sin registro de la sesión no se afirma nada de ella; y lo que no está cancelado no tiene desenlace', () => {
  assert.equal(de({}), 'Cancelada · a tiempo');
  assert.equal(de({ bono_suscripcion_id: 'b', bono_consumo_rastreado: null }), 'Cancelada · a tiempo');
  assert.equal(de({ cancelada_tardia: null }), null);
  assert.equal(de({ estado: 'CONFIRMADA', cuota_suscripcion_id: 's' }), null);
});

test('lo que lee ella: en segunda persona, y solo lo que sigue siendo cierto', () => {
  const ella = (r: Partial<ReservaCancelada>, p: Partial<Omit<typeof sin, 'teniaPlaza'>> & { teniaPlaza?: boolean | null; cuotaEnPie?: boolean } = {}) =>
    desenlaceDeCancelacion({ ...base, ...r }, { ...sin, cuotaEnPie: true, ...p, paraElla: true });
  const devuelta = { cuota_suscripcion_id: 's', cancelada_tardia: false };
  const gastada = { cuota_suscripcion_id: 's', gasta_clase_cuota: true, cancelada_tardia: true };
  assert.equal(ella(devuelta), 'Sesión devuelta a tu cuota · a tiempo');
  assert.equal(ella(gastada), 'Sesión no devuelta: cuenta en tu cuota · fuera de plazo');
  assert.equal(ella({}, { teniaPlaza: false }), 'No tenías plaza: no gastaste ninguna sesión');

  // La cuota que pagaba ya no vive, u otra reserva suya cuenta esa sesión: ni devuelta ni gastada.
  assert.equal(ella(devuelta, { cuotaEnPie: false }), 'Cancelada · a tiempo');
  assert.equal(ella(gastada, { cuotaEnPie: false }), 'Cancelada · fuera de plazo');
  // Cuota sin reparto: tampoco, ni con la marca de gastada (puede ser de una actividad sin tope).
  assert.equal(ella({ cancelada_tardia: false }), 'Cancelada · a tiempo');
  assert.equal(ella({ gasta_clase_cuota: true, cancelada_tardia: true }), 'Cancelada · fuera de plazo');
  assert.equal(ella({ gasta_clase_cuota: true, cancelada_tardia: true }, { claseCancelada: true }), null);

  // Una pérdida nunca va acompañada de «a tiempo».
  assert.equal(ella({}, { recuperacionSinDevolver: true }), 'Recuperación no devuelta');
  assert.equal(ella({ bono_suscripcion_id: 'b', cancelada_tardia: false }), 'Sesión no devuelta al bono');
  assert.equal(ella({ bono_suscripcion_id: 'b', cancelada_tardia: true }), 'Sesión no devuelta al bono · fuera de plazo');

  const nula = { teniaPlaza: null };
  assert.equal(ella(devuelta, nula), 'Cancelada · a tiempo');
  assert.equal(ella({ bono_suscripcion_id: 'b', cancelada_tardia: true }, nula), 'Cancelada · fuera de plazo');
  assert.equal(ella({ bono_suscripcion_id: 'b', bono_devuelto_en: '2026-12-01' }, nula), 'Sesión devuelta al bono · a tiempo');
  assert.equal(ella(gastada, nula), 'Sesión no devuelta: cuenta en tu cuota · fuera de plazo');
  assert.equal(ella({ cancelada_tardia: null }, nula), null);
});
