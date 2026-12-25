// Tentare Manager: lo último que se leyó, guardado en el dispositivo para enseñarlo sin conexión.
// PURO (sin `@/`, almacén inyectado): lo prueba el runner de Node.
//
// Reglas:
// - Solo LECTURAS que no llevan datos de clientas (la agenda: horas, clases y recuentos). La lista
//   con nombres no se guarda nunca: sin red se sigue viendo la que hay en pantalla, y nada más.
// - La clave lleva la persona y la sede (y `use-lectura` le añade el rol): otra cuenta en el mismo móvil, otra sede u
//   otro rol no ven lo de antes.
// - Se vacía entera al cerrar sesión y al cambiar de sede, y caduca sola.
// - Las ESCRITURAS no se guardan para «mandarlas luego»: marcar sin red falla y se dice. Una cola
//   podría marcar a alguien horas después de que otra persona lo corrigiera.

export const PREFIJO_CACHE = 'tentare-manager:v1:';
/** Pasado esto, lo guardado no se enseña: mejor «sin conexión» que una agenda de hace semanas. */
export const CADUCA_MS = 3 * 24 * 3_600_000;

export interface Guardado<T> { en: number; datos: T }

type Lector = Pick<Storage, 'getItem' | 'removeItem'>;
type Escritor = Pick<Storage, 'setItem'>;
type Recorrible = Pick<Storage, 'key' | 'removeItem' | 'length'>;

export function claveCache(userId: string, studioId: string, que: string): string {
  return `${PREFIJO_CACHE}${userId}:${studioId}:${que}`;
}

export function leerCache<T>(almacen: Lector | null, clave: string, ahora: number): Guardado<T> | null {
  if (!almacen) return null;
  try {
    const crudo = almacen.getItem(clave);
    if (!crudo) return null;
    const g = JSON.parse(crudo) as Partial<Guardado<T>>;
    if (typeof g?.en !== 'number' || !('datos' in g) || ahora - g.en > CADUCA_MS || g.en > ahora + 60_000) {
      almacen.removeItem(clave);
      return null;
    }
    return { en: g.en, datos: g.datos as T };
  } catch {
    return null;
  }
}

/** Guarda sin romper nada si no se puede (modo privado, almacén lleno). */
export function guardarCache<T>(almacen: Escritor | null, clave: string, datos: T, ahora: number): void {
  if (!almacen) return;
  try { almacen.setItem(clave, JSON.stringify({ en: ahora, datos } satisfies Guardado<T>)); } catch { /* sin sitio */ }
}

/** Lo último leído mientras la app sigue abierta: volver a una pantalla la enseña al momento y se pone al día por detrás.
 *  Vive en la memoria y nunca en el dispositivo, así que vale también para lo que no se guarda (nombres, dinero). */
const recientes = new Map<string, Guardado<unknown>>();
/** Pasado esto, mejor el hueco de carga que una cifra de hace rato. */
export const RECIENTE_MS = 10 * 60_000;

export function recordar<T>(clave: string, datos: T, ahora: number): void {
  recientes.set(clave, { en: ahora, datos });
}

export function reciente<T>(clave: string, ahora: number): Guardado<T> | null {
  const g = recientes.get(clave);
  return g && ahora - g.en <= RECIENTE_MS ? g as Guardado<T> : null;
}

/** Donde supabase-js guarda la sesión del panel (la de la clienta, `sb-portal-auth`, no). */
const CLAVE_AUTH = /^sb-[a-z0-9-]+-auth-token$/i;

/** De quién es la sesión guardada, para cuando auth no la puede dar: caducada y sin red para renovarla. */
export function usuarioDeLaSesion(almacen: (Pick<Storage, 'getItem'> & Recorrible) | null): string | null {
  if (!almacen) return null;
  try {
    for (let i = 0; i < almacen.length; i++) {
      const k = almacen.key(i);
      if (!k || !CLAVE_AUTH.test(k)) continue;
      const id = (JSON.parse(almacen.getItem(k) ?? 'null') as { user?: { id?: unknown } } | null)?.user?.id;
      if (typeof id === 'string') return id;
    }
  } catch { /* modo privado, o no es lo que esperábamos */ }
  return null;
}

/** Borra todo lo de Manager (de cualquier persona y sede), también lo de la memoria. */
export function vaciarCache(almacen: Recorrible | null): void {
  recientes.clear();
  if (!almacen) return;
  try {
    const claves: string[] = [];
    for (let i = 0; i < almacen.length; i++) {
      const k = almacen.key(i);
      if (k?.startsWith(PREFIJO_CACHE)) claves.push(k);
    }
    for (const k of claves) almacen.removeItem(k);
  } catch { /* modo privado */ }
}
