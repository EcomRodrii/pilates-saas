/**
 * El día que manda para el IVA de una factura: el de la operación si es distinto
 * del de expedición (un cobro de diciembre facturado en enero va al cuarto
 * trimestre), y si no, el de expedición.
 */
export function fechaFiscal(f: { fechaEmision?: string | null; fechaOperacion?: string | null }): string {
  return (f.fechaOperacion || f.fechaEmision || '').slice(0, 10);
}

/** La fecha de operación de la factura de un cobro: solo si es anterior a la de expedición. */
export function fechaOperacionDeCobro(fechaCobro: string | null | undefined, fechaEmision: string): string | null {
  const cobro = (fechaCobro ?? '').slice(0, 10);
  return cobro && cobro < fechaEmision.slice(0, 10) ? cobro : null;
}
