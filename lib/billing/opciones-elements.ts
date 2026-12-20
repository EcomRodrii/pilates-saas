// Lo que Elements declara del cobro ANTES de que exista el PaymentIntent. Tiene que casar con
// `parametrosPaymentIntentEmbebido`: si no, Stripe rechaza la confirmación («no se ha cobrado», pero no se puede pagar).
// El cobro del servidor usa métodos automáticos, así que aquí NO se listan métodos (`allowedPaymentMethodTypes` /
// `paymentMethodTypes`): con la lista, ningún pago de la Reserva pasaba (20-dic-2026).
export function opcionesDeCobro(d: { importeCentimos: number; guardaParaRenovar: boolean; sesionTarjetas?: string | null }) {
  return {
    mode: 'payment' as const,
    amount: d.importeCentimos,
    currency: 'eur',
    locale: 'es' as const,
    ...(d.guardaParaRenovar ? { setupFutureUsage: 'off_session' as const } : {}),
    ...(d.sesionTarjetas && !d.guardaParaRenovar ? { customerSessionClientSecret: d.sesionTarjetas } : {}),
  };
}
