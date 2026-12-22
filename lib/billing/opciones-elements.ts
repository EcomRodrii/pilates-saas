// Lo que Elements declara del cobro ANTES de que exista el PaymentIntent. Tiene que casar con
// `parametrosPaymentIntentEmbebido`: si no, Stripe rechaza la confirmación («no se ha cobrado», pero no se puede pagar).
// El cobro del servidor usa métodos automáticos, así que aquí NO se listan métodos (`allowedPaymentMethodTypes` /
// `paymentMethodTypes`): con la lista, ningún pago de la Reserva pasaba (20-dic-2026).
// Métodos que sacan de la app: el cobro va con `allow_redirects: 'never'` y los rechaza, así que no se ofrecen. Visto en
// modo test: sin esto el formulario enseñaba Klarna, iDEAL, Bancontact y EPS, y ninguno se podía confirmar. Si el
// estudio activa en Stripe uno que no esté aquí, aparecería: se rechazaría sin cobrar.
export const METODOS_QUE_NO_SE_OFRECEN = [
  'affirm', 'afterpay_clearpay', 'alipay', 'amazon_pay', 'bancontact', 'billie', 'bizum', 'blik', 'eps', 'ideal',
  'klarna', 'mb_way', 'mobilepay', 'multibanco', 'p24', 'paypal', 'revolut_pay', 'satispay', 'sepa_debit', 'twint',
  'wechat_pay',
];

export function opcionesDeCobro(d: { importeCentimos: number; guardaParaRenovar: boolean; sesionTarjetas?: string | null }) {
  return {
    mode: 'payment' as const,
    amount: d.importeCentimos,
    currency: 'eur',
    locale: 'es' as const,
    excludedPaymentMethodTypes: METODOS_QUE_NO_SE_OFRECEN,
    ...(d.guardaParaRenovar ? { setupFutureUsage: 'off_session' as const } : {}),
    ...(d.sesionTarjetas && !d.guardaParaRenovar ? { customerSessionClientSecret: d.sesionTarjetas } : {}),
  };
}
