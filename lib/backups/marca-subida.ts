// Marca de una copia apuntada en `backups` cuyo objeto aún se está subiendo a R2 (I-128). Va en `datos`.
// Solo cuenta la marca EXACTA: una fila con `storage_key` y cualquier otro contenido es una copia de verdad.
export const COPIA_SUBIENDO = { subiendo: true } as const;
/** Para filtrar en PostgREST por igualdad de jsonb. */
export const FILTRO_COPIA_SUBIENDO = JSON.stringify(COPIA_SUBIENDO);

export function esCopiaSubiendo(datos: unknown): boolean {
  if (!datos || typeof datos !== 'object') return false;
  const claves = Object.keys(datos);
  return claves.length === 1 && (datos as { subiendo?: unknown }).subiendo === true;
}
