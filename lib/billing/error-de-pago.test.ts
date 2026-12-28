import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { desenlaceDeErrorDePago, estadoTrasError, MENSAJE_PAGO_CERRADO } from './error-de-pago.ts';

test('un intento ya cobrado o cobrándose no se presenta como fallo', () => {
  assert.equal(desenlaceDeErrorDePago('succeeded'), 'pagado');
  assert.equal(desenlaceDeErrorDePago('processing'), 'pagado');
});

test('un intento cancelado no es un problema de la tarjeta', () => {
  assert.equal(desenlaceDeErrorDePago('canceled'), 'cerrado');
  assert.doesNotMatch(MENSAJE_PAGO_CERRADO, /tarjeta/);
});

test('cualquier otro estado, o sin estado, sigue siendo un rechazo', () => {
  for (const e of ['requires_payment_method', 'requires_action', 'requires_confirmation', undefined, null]) {
    assert.equal(desenlaceDeErrorDePago(e), 'rechazado');
  }
});

// I-037: la segunda pestaña confirma un cobro que la primera ya completó.
const stripeQueContesta = (status: string | 'falla', vistos: string[] = []) => ({
  retrievePaymentIntent: async (cs: string) => {
    vistos.push(cs);
    if (status === 'falla') throw new Error('sin red');
    return { paymentIntent: { status } };
  },
});

test('I-037: el error no trae el estado → se pregunta, y un cobro ya completado cuenta como pagado', async () => {
  const vistos: string[] = [];
  const quedo = await estadoTrasError(stripeQueContesta('succeeded', vistos), 'pi_x_secret_y', {});
  assert.deepEqual(vistos, ['pi_x_secret_y']);
  assert.equal(desenlaceDeErrorDePago(quedo), 'pagado');
});

test('I-037: si el error ya lo trae, no se pregunta; si no se puede saber, no se da por pagado', async () => {
  const vistos: string[] = [];
  assert.equal(await estadoTrasError(stripeQueContesta('succeeded', vistos), 'cs', { payment_intent: { status: 'requires_payment_method' } }), 'requires_payment_method');
  assert.equal(vistos.length, 0);
  assert.equal(await estadoTrasError(stripeQueContesta('falla'), 'cs', {}), undefined);
  assert.equal(await estadoTrasError({ retrievePaymentIntent: () => new Promise(() => {}) }, 'cs', {}, 5), undefined);
});

test('I-037: la hoja de la app y el botón exprés miran cómo quedó el cobro antes de dar el error', () => {
  for (const f of ['HojaPagarYReservar', 'PagoExpres']) {
    const s = readFileSync(join(import.meta.dirname, '..', '..', `components/student/domain/${f}.tsx`), 'utf8');
    assert.match(s, /await estadoTrasError\(/, f);
    assert.doesNotMatch(s, /if \((r\.)?error\) \{ (setFallo|onFallo)/, f);
  }
});

test('sin saber cómo quedó el cobro no se afirma que no se ha cobrado; un dato mal escrito sigue diciendo cuál', async () => {
  const { mensajeTrasError, MENSAJE_PAGO_SIN_COMPROBAR, MENSAJE_PAGO_CERRADO } = await import('./error-de-pago.ts');
  assert.equal(mensajeTrasError(undefined, { type: 'api_connection_error', message: 'Sin conexión' }), MENSAJE_PAGO_SIN_COMPROBAR);
  assert.equal(mensajeTrasError(undefined, {}), MENSAJE_PAGO_SIN_COMPROBAR);
  assert.equal(mensajeTrasError(undefined, { type: 'validation_error', message: 'Falta el CVC' }), 'Falta el CVC');
  assert.equal(mensajeTrasError('requires_payment_method', { type: 'card_error', message: 'Tarjeta rechazada' }), 'Tarjeta rechazada');
  assert.equal(mensajeTrasError('canceled', { message: 'x' }), MENSAJE_PAGO_CERRADO);
});

test('el texto técnico de Stripe no llega a la pantalla; el de la tarjeta sí', async () => {
  const { mensajeTrasError, textoParaElla } = await import('./error-de-pago.ts');
  const integracion = { type: 'invalid_request_error', message: 'The provided setup_future_usage (null) does not match the expected setup_future_usage (off_session).' };
  assert.equal(mensajeTrasError('requires_payment_method', integracion), 'El pago no se ha completado. No te hemos cobrado nada.');
  assert.equal(textoParaElla(integracion, 'respaldo'), 'respaldo');
  assert.equal(textoParaElla({ type: 'card_error', message: 'Tarjeta rechazada' }, 'respaldo'), 'Tarjeta rechazada');
});
