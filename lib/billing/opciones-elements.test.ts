import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcionesDeCobro } from './opciones-elements.ts';
import { parametrosPaymentIntentEmbebido, type DatosCompraEmbebida } from './pago-embebido-parametros.ts';

const DATOS = { amountCentimos: 1500, planNombre: 'Clase suelta', socioEmail: 'alumna@ejemplo.test', studioId: 'studio-ficticio', planId: 'plan-ficticio' } as unknown as DatosCompraEmbebida;

test('el formulario de pago y el cobro del servidor declaran lo mismo (si no, Stripe no deja pagar)', () => {
  const cobro = parametrosPaymentIntentEmbebido(DATOS);
  const form = opcionesDeCobro({ importeCentimos: 1500, guardaParaRenovar: false }) as Record<string, unknown>;
  assert.equal(cobro.automatic_payment_methods?.enabled, true);
  assert.equal(cobro.payment_method_types, undefined);
  assert.equal(form.allowedPaymentMethodTypes, undefined);
  assert.equal(form.paymentMethodTypes, undefined);
  assert.equal(form.amount, cobro.amount);
  assert.equal(form.currency, cobro.currency);
});

test('la cuota guarda la tarjeta en los dos lados; una compra suelta, en ninguno', () => {
  const cuota = parametrosPaymentIntentEmbebido({ ...DATOS, usoFuturo: 'off_session' } as DatosCompraEmbebida);
  assert.equal(opcionesDeCobro({ importeCentimos: 1500, guardaParaRenovar: true }).setupFutureUsage, cuota.setup_future_usage);
  assert.equal(opcionesDeCobro({ importeCentimos: 1500, guardaParaRenovar: false }).setupFutureUsage, parametrosPaymentIntentEmbebido(DATOS).setup_future_usage);
});
