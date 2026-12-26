// Rutas de Tentare Manager. PURO (sin `@/`): lo usan el login, el shell y los tests de Node.

/** Donde empieza Manager. */
export const INICIO_MANAGER = '/manager/hoy';

export const RUTA_KIOSCO = '/manager/kiosco';

/** Cualquier pantalla de Manager, su portada incluida. */
export const esDeManager = (ruta: string | null | undefined): boolean => !!ruta && /^\/manager(\/|$)/.test(ruta);

/**
 * Lo que puede pintarse con el modo kiosco encendido: Manager, que solo enseña el kiosco, y la entrada, que no enseña
 * nada del estudio (es donde acaba quien se queda sin sesión). Todo lo demás vuelve al kiosco.
 */
export const seVeConElKiosco = (ruta: string | null): boolean => esDeManager(ruta) || ruta === '/login';

/**
 * Si `ruta` es una pantalla de Manager a la que el login puede devolver (`?destino=`).
 * Cerrado a propósito: sin consulta, sin fragmento y sin `..`, para que el login no se
 * convierta en un redirector abierto con nuestro propio dominio.
 */
export function esRutaDeManager(ruta: string | null | undefined): ruta is string {
  return typeof ruta === 'string' && /^\/manager\/[a-z]+(?:-[a-z]+)*(?:\/[A-Za-z0-9-]+)?$/.test(ruta);
}
