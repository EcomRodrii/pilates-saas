// Datos del destinatario que exige su factura (RD 1619/2012, arts. 6 y 7). Lo usan el servidor (que decide) y el
// panel (que avisa antes), para que digan lo mismo. Sin imports: `node --test` no resuelve el alias `@/`.
//
// Con NIF la factura es completa (F1) y necesita domicilio. Sin NIF es simplificada (F2) y no pide ninguno de los
// dos. Nunca se convierte una en otra para saltarse el dato que falta: la completa espera.

export function faltaDomicilioReceptor(s: { nif?: string | null; direccion?: string | null } | null | undefined): boolean {
  return !!s?.nif?.trim() && !s.direccion?.trim();
}

export const MENSAJE_FALTA_DOMICILIO =
  'Falta la dirección del cliente, así que su factura completa queda pendiente. Complétala en su ficha y hazla desde allí.';
