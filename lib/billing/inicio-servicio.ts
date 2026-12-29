// Venta anticipada de una cuota (migr 20261229100000): se cobra al comprar y da derechos desde `inicio_servicio`.
// Apagada salvo con `NEXT_PUBLIC_VENTA_ANTICIPADA=1` (desarrollo y pruebas): la factura de un servicio futuro está
// por revisar con la gestoría. Las cuotas vendidas así se reconocen por `suscripciones.derechos_desde`.
// Sin dependencias: lo leen el checkout, la entrega, la Caja, el panel y el editor.

export const ventaAnticipadaActiva = (): boolean => process.env.NEXT_PUBLIC_VENTA_ANTICIPADA === '1';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** El primer día de servicio si todavía está por llegar; `null` = la cuota empieza hoy, como siempre. */
export function inicioFuturo(inicioServicio: unknown, hoyISO: string): string | null {
  return typeof inicioServicio === 'string' && ISO.test(inicioServicio) && inicioServicio > hoyISO ? inicioServicio : null;
}

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Para el recibo: el periodo que se cobra. */
export const textoServicio = (desde: string, hasta: string): string => `servicio del ${dia(desde)} al ${dia(hasta)}`;

/** Para quien compra, antes de pagar. */
export const fraseServicio = (desde: string, hasta: string): string =>
  `Se cobra ahora. Empieza el ${dia(desde)} y vale hasta el ${dia(hasta)}: antes de ese día no podrás reservar con ella.`;

export const AVISO_VENTA_ANTICIPADA_APAGADA = 'Esta cuota todavía no se puede contratar. No se ha cobrado nada; pregunta en el estudio.';
export const AVISO_SIN_PAGAR_Y_RESERVAR = 'Esta cuota aún no ha empezado: cómprala sola y reserva a partir de su primer día. No se ha cobrado nada.';
export const AVISO_SOLO_ONLINE = 'Esta cuota se vende por adelantado solo online (app o web) hasta su primer día de servicio.';

/**
 * Lo que la base decidirá al entregar. `metadata` es lo vendido al abrir el cobro y manda; si la tarifa pasó a venta
 * anticipada con un cobro ya abierto, se respeta lo que se vendió: empieza hoy.
 */
export function derechosDeLaEntrega(vendidoDesde: unknown, inicioDeLaTarifa: unknown, hoyISO: string): { base: string; derechosDesde: string | null } {
  const vendido = typeof vendidoDesde === 'string' && ISO.test(vendidoDesde) ? vendidoDesde : null;
  if (vendido) return { base: vendido > hoyISO ? vendido : hoyISO, derechosDesde: vendido };
  return { base: hoyISO, derechosDesde: inicioFuturo(inicioDeLaTarifa, hoyISO) ? hoyISO : null };
}
