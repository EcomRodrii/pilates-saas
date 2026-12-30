import type { StripeCheckoutExpressCheckoutElementOptions } from '@stripe/stripe-js';

// Los botones de arriba al reactivar: Apple Pay y Google Pay, en una fila. `always`: Apple Pay también
// fuera de Safari (se paga escaneando con el iPhone). El resto no entra: la sesión es solo de tarjeta.
// Sin `maxRows`: Stripe rechaza el Element entero si va junto a `overflow: 'never'`.
export const EXPRES = {
  buttonHeight: 40,
  buttonTheme: { applePay: 'black', googlePay: 'black' },
  buttonType: { applePay: 'plain', googlePay: 'plain' },
  layout: { maxColumns: 2, overflow: 'never' },
  paymentMethodOrder: ['applePay', 'googlePay'],
  paymentMethods: { applePay: 'always', googlePay: 'always', link: 'never', amazonPay: 'never', paypal: 'never', klarna: 'never' },
} satisfies StripeCheckoutExpressCheckoutElementOptions;
