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

// Lo que de verdad se marca cuando hay varios recibos delante: todos menos los que quien cobra ha quitado. Ningún
// botón de «cobrar varios» puede dar por cobrado un recibo que no se haya visto y podido quitar (un proporcional que
// no se ha cobrado entraba con la mensualidad, y marcado a mano no se puede deshacer desde el panel).
export function seleccionDeRecibos<R extends { id: string; importe: number }>(recibos: readonly R[], quitados: ReadonlySet<string>) {
  const elegidos = recibos.filter((r) => !quitados.has(r.id));
  return { ids: elegidos.map((r) => r.id), total: elegidos.reduce((t, r) => t + Math.round(r.importe * 100), 0) / 100 };
}
