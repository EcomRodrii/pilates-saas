// El correo con el que se abre un pago cuando la petición no trae ninguno. Sin `customer_email` lo escribe quien paga,
// y la búsqueda de sus pagos por correo (`cuota-un-solo-cobro`) puede no volver a encontrarlo.
// Estricto a propósito: con un correo que no admite, Stripe rechaza la sesión entera. Ante la duda no se manda.
const RE_CORREO = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

export function correoParaElPago(correo: string | null | undefined): string | null {
  const e = correo?.trim().toLowerCase() ?? '';
  return e.length <= 254 && RE_CORREO.test(e) ? e : null;
}
