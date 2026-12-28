// Qué entradas de un grupo del menú ve ESTA persona en ESTE estudio, y en qué orden. Lo comparten el menú lateral del panel y
// el de Manager: un módulo que el estudio ocultó no puede reaparecer en el móvil. Puro, sin `@/`.

import { filtrarItemsMenu, ordenarItemsMenu } from '../layout-runtime.ts';
import { ESSENTIAL_HREFS } from '../nav-config.ts';
import { activoEnModulos } from './menu.ts';

export interface MenuDelEstudio {
  panelNuevo: boolean;
  ocultos: ReadonlySet<string>;
  activados: readonly string[];
  /** Con el panel de siempre, «Esencial / Todo» de este navegador. */
  modo: 'esencial' | 'avanzado';
  orden: readonly string[];
}

export function itemsDelMenu<T extends { href: string }>(items: T[], puedeVer: (href: string) => boolean, m: MenuDelEstudio): T[] {
  // ⚠️ Ordenar DESPUÉS de filtrar, no antes: ordenar primero recorre también lo que este rol no puede ver.
  return ordenarItemsMenu(
    // Con el panel nuevo, lo que dice Módulos y nada más: sin «Esencial / Todo» (lib/modulos/menu.ts).
    m.panelNuevo
      ? items.filter((i) => puedeVer(i.href) && activoEnModulos(i.href, { ocultos: [...m.ocultos], activados: m.activados }))
      : filtrarItemsMenu(items, { puedeVer, ocultos: new Set(m.ocultos), modo: m.modo, esenciales: ESSENTIAL_HREFS }),
    m.orden,
  );
}
