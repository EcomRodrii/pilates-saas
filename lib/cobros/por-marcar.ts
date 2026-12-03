// Qué recibos de una clienta marca «Marcar pagado» desde la lista: los que ya tocaba pagar. Un recibo que vence más
// adelante no; lo que está en el banco (EN_CURSO) o devuelto se resuelve en Cobros.
export function recibosPorMarcar<R extends { socioId: string | null; estado: string; fechaVencimiento: string | null }>(
  recibos: readonly R[],
  socioId: string,
  hoyISO: string,
): R[] {
  return recibos.filter((r) => r.socioId === socioId && (
    r.estado === 'FALLIDO' || (r.estado === 'PENDIENTE' && (!r.fechaVencimiento || r.fechaVencimiento.slice(0, 10) <= hoyISO))
  ));
}
