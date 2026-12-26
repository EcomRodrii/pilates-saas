/** ¿Puede el equipo asignar esta tarifa desde el panel? A la venta, o marcada como de venta interna (nunca archivada).
 *  La web, el widget y la app NO usan esto: para ellos solo cuenta `activo`. El servidor lo vuelve a comprobar. */
export function asignableEnPanel(p: { activo: boolean; ventaInterna?: boolean; archivadoEn?: string | null }): boolean {
  return !p.archivadoEn && (p.activo || p.ventaInterna === true);
}
