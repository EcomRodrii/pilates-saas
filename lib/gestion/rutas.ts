// Rutas de Tentare Manager. PURO (sin `@/`): lo usan el login, el shell y los tests de Node.

/** Donde empieza Manager. */
export const INICIO_MANAGER = '/manager/hoy';

/**
 * Si `ruta` es una pantalla de Manager a la que el login puede devolver (`?destino=`).
 * Cerrado a propósito: sin consulta, sin fragmento y sin `..`, para que el login no se
 * convierta en un redirector abierto con nuestro propio dominio.
 */
export function esRutaDeManager(ruta: string | null | undefined): ruta is string {
  return typeof ruta === 'string' && /^\/manager\/[a-z]+(?:\/[A-Za-z0-9-]+)?$/.test(ruta);
}
