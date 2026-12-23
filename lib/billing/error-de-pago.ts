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
