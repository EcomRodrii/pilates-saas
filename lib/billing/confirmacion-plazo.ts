// Gracia de un cobro pendiente de confirmar: 7 días desde el VENCIMIENTO, sin reiniciarse.
export const DIAS_GRACIA_CONFIRMACION = 7;

/** Último día (incluido) para confirmar. */
export function ultimoDiaParaConfirmar(fechaVencimiento: string): string {
  const d = new Date(`${fechaVencimiento.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + DIAS_GRACIA_CONFIRMACION);
  return d.toISOString().slice(0, 10);
}

export function plazoConfirmacionAgotado(fechaVencimiento: string, hoy: string): boolean {
  return hoy.slice(0, 10) > ultimoDiaParaConfirmar(fechaVencimiento);
}
