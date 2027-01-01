import type { SupabaseClient } from '@supabase/supabase-js';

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

// «Sin marca»: `datos` NULL (copia en R2 confirmada) o distinto de la marca exacta. Las comillas son las que pide
// PostgREST para un valor con caracteres reservados dentro de `or=()`.
export const FILTRO_COPIA_COMPLETA = `datos.is.null,datos.neq.${JSON.stringify(FILTRO_COPIA_SUBIENDO)}`;

/**
 * Las copias terminadas de un estudio, en UNA consulta: no hay segunda lectura que falle ni carrera entre dos, y
 * `datos` (el snapshot) no viaja. La usan la lista del panel y la retención.
 */
export function copiasCompletas(cliente: { from(tabla: 'backups'): ReturnType<SupabaseClient['from']> }, studioId: string, columnas: string) {
  return cliente.from('backups').select(columnas).eq('studio_id', studioId).or(FILTRO_COPIA_COMPLETA);
}
