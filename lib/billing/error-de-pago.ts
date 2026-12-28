// Qué significa un error de `confirmPayment` según cómo haya quedado el PaymentIntent. Solo decide qué se le DICE a la
// persona: no cobra, no cancela ni entrega nada.
export type DesenlaceErrorDePago = 'pagado' | 'cerrado' | 'rechazado';

// «Con él»: si otra pestaña pagó la misma compra, este intento no cobró pero la compra sí puede estar hecha.
export const MENSAJE_PAGO_CERRADO = 'Este intento de pago ya no está abierto y con él no se te ha cobrado nada. Si no has pagado ya por otro lado, vuelve a empezar para ver si sigue disponible.';

export function desenlaceDeErrorDePago(estado: string | null | undefined): DesenlaceErrorDePago {
  // Cobrado o cobrándose (otra pestaña del mismo intento): decir «no se ha cobrado» sería falso.
  if (estado === 'succeeded' || estado === 'processing') return 'pagado';
  // Cancelado: su plaza apartada caducó y fue para otra persona, u otro intento lo sustituyó. La tarjeta no tiene nada que ver.
  if (estado === 'canceled') return 'cerrado';
  return 'rechazado';
}

// Cómo ha quedado un intento que `confirmPayment` devolvió con error. Si el error no lo trae (al confirmar un cobro que
// otra pestaña ya completó, p. ej.), se le pregunta a Stripe, sin quedarse colgado.
export async function estadoTrasError(
  stripe: { retrievePaymentIntent(clientSecret: string): Promise<{ paymentIntent?: { status: string } }> },
  clientSecret: string,
  error: { payment_intent?: { status: string } | null },
  esperaMs = 10_000,
): Promise<string | undefined> {
  if (error.payment_intent?.status) return error.payment_intent.status;
  let reloj: Parameters<typeof clearTimeout>[0]; // número en el navegador, objeto en Node
  const visto = await Promise.race([
    stripe.retrievePaymentIntent(clientSecret).catch(() => undefined),
    new Promise<undefined>((ok) => { reloj = setTimeout(ok, esperaMs); }),
  ]).finally(() => clearTimeout(reloj));
  return visto?.paymentIntent?.status;
}

export const MENSAJE_PAGO_SIN_COMPROBAR = 'No hemos podido comprobar si el pago se ha hecho. Antes de volver a intentarlo, mira tus reservas.';

/** El texto de Stripe solo se enseña si está escrito para quien paga (tarjeta rechazada o dato mal puesto). El resto
 *  («setup_future_usage», integración, API) es para quien programa: en inglés, y puede empujar a pagar dos veces. */
export function textoParaElla(error: { type?: string; message?: string }, respaldo: string): string {
  return (error.type === 'card_error' || error.type === 'validation_error') && error.message ? error.message : respaldo;
}

/** Qué decir cuando `confirmPayment` dio error y el cobro no consta como hecho. `estado` sin valor = no se sabe cómo quedó. */
export function mensajeTrasError(estado: string | undefined, error: { type?: string; message?: string }): string {
  const sinCobro = textoParaElla(error, 'El pago no se ha completado. No te hemos cobrado nada.');
  // Un dato mal escrito no llega a intentar el cobro.
  if (error.type === 'validation_error') return sinCobro;
  if (estado === undefined) return MENSAJE_PAGO_SIN_COMPROBAR;
  return desenlaceDeErrorDePago(estado) === 'cerrado' ? MENSAJE_PAGO_CERRADO : sinCobro;
}
