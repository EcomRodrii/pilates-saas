import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerEventoRegistro } from './embedded-eventos.ts';

const ev = (event: string, data: object) => JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event, data });

test('fin normal y fin de coexistencia (que puede llegar sin número)', () => {
  assert.deepEqual(leerEventoRegistro(ev('FINISH', { waba_id: '1', phone_number_id: '2' })),
    { tipo: 'fin', wabaId: '1', phoneNumberId: '2', businessId: undefined, coexistencia: false });
  assert.deepEqual(leerEventoRegistro(ev('FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', { waba_id: '1' })),
    { tipo: 'fin', wabaId: '1', phoneNumberId: undefined, businessId: undefined, coexistencia: true });
});

test('si Meta no deja seguir, se conserva su motivo; lo demás se ignora', () => {
  assert.deepEqual(leerEventoRegistro(ev('CANCEL', { error_message: 'El número no se puede usar' })), { tipo: 'cancelado', motivo: 'El número no se puede usar' });
  assert.deepEqual(leerEventoRegistro(ev('CANCEL', { current_step: 'X' })), { tipo: 'cancelado', motivo: null });
  assert.equal(leerEventoRegistro('no es json'), null);
  assert.equal(leerEventoRegistro(JSON.stringify({ type: 'OTRO' })), null);
});
