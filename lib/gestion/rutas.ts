// Rutas de Tentare Manager. PURO (sin `@/`): lo usan el login, el shell y los tests de Node.

/** Donde empieza Manager. */
export const INICIO_MANAGER = '/manager/hoy';

/** La marca que la carcasa de iOS añade al User-Agent (`capacitor.config.ts`). */
export const MARCA_UA_MANAGER = 'TentareManager';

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

const CLAVE_VUELTA = 'tentare:manager-vuelta-oauth';
const CADUCA_VUELTA_MS = 15 * 60_000;
type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Google y Apple devuelven a `/login` a secas: justo antes de irse se guarda a qué pantalla de Manager se iba. */
export function guardarVueltaAManager(ruta: string | null | undefined, ahora = Date.now(), donde?: Almacen): void {
  try {
    const pestana = donde ?? window.sessionStorage;
    if (esRutaDeManager(ruta)) pestana.setItem(CLAVE_VUELTA, JSON.stringify({ ruta, guardado: ahora }));
    else pestana.removeItem(CLAVE_VUELTA);
  } catch { /* sin almacenamiento */ }
}

/** Al volver. De un solo uso, de la misma pestaña y con la misma lista cerrada que `?destino=`. */
export function recogerVueltaAManager(ahora = Date.now(), donde?: Almacen): string | null {
  try {
    const pestana = donde ?? window.sessionStorage;
    const d = JSON.parse(pestana.getItem(CLAVE_VUELTA) ?? 'null') as { ruta?: string; guardado?: number } | null;
    pestana.removeItem(CLAVE_VUELTA);
    if (!d || typeof d.guardado !== 'number' || ahora - d.guardado > CADUCA_VUELTA_MS) return null;
    return esRutaDeManager(d.ruta) ? d.ruta : null;
  } catch {
    return null;
  }
}
