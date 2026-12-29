// El menú que cada sede tiene puesto (módulos ocultos, activados y orden), leído para Manager. Dos reglas: lo de una sede no
// vale en otra, y un fallo de red no hace reaparecer lo que el estudio ocultó. Puro (sin `@/`): menu-de-sede.test.ts.

import type { LayoutConfig } from '../layout-schema.ts';

export type MenuGuardado = Partial<Pick<LayoutConfig, 'ocultos' | 'activados' | 'orden'>>;

export interface Dependencias {
  /** La petición (`fetchLayout`), que guarda en memoria sin saber de qué sede es. */
  pedir: () => Promise<MenuGuardado>;
  olvidar: () => void;
  almacen: Pick<Storage, 'getItem' | 'setItem'> | null;
}

const clave = (studioId: string) => `gm-menu:${studioId}`;

export function lectorDeMenu() {
  // De qué sede es lo que la petición guarda en memoria: Manager puede pasar a otra sin recargar la página.
  let cacheDe: string | null = null;
  return async (studioId: string, d: Dependencias): Promise<MenuGuardado> => {
    if (cacheDe !== studioId) { d.olvidar(); cacheDe = studioId; }
    try {
      const { ocultos, activados, orden } = await d.pedir();
      try { d.almacen?.setItem(clave(studioId), JSON.stringify({ ocultos, activados, orden })); } catch { /* sin sitio: se vuelve a pedir */ }
      return { ocultos, activados, orden };
    } catch {
      // Sin lectura: lo último de ESTA sede; si no hay nada, el menú entero (mejor de más, como el panel).
      try { return (JSON.parse(d.almacen?.getItem(clave(studioId)) ?? 'null') as MenuGuardado | null) ?? {}; } catch { return {}; }
    }
  };
}

/** Lo leído solo se pinta en la sede para la que se leyó. */
export const delaSede = (leido: { studioId: string; layout: MenuGuardado } | null, studioId: string): MenuGuardado | null =>
  leido?.studioId === studioId ? leido.layout : null;
