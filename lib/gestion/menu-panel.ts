// Lo que el panel tiene y Manager no pinta con pantalla propia, para ofrecerlo en el móvil: abre la pantalla real del panel
// dentro del marco del móvil. Sale de las mismas fuentes que el menú del panel y que Configuración (sus roles incluidos),
// así que no hay una segunda lista de permisos.
//
// Puro (sin `@/`): menu-panel.test.ts.

import { seccionesDelMenu } from '../nav-panel-nuevo.ts';
import { itemsDelMenu, type MenuDelEstudio } from '../modulos/items-del-menu.ts';
import { submenuDe } from '../nav-submenus.ts';
import { externasVisibles, seccionesVisibles } from '../configuracion/destino.ts';
import { tarjetaVisible, type TarjetaId } from '../configuracion/secciones.ts';
import { puedeVer } from '../permisos-reglas.ts';
import { puedeAbrir, type QuienMira } from './destino-aviso.ts';
import { pantallaEnMovil } from './direcciones.ts';

export interface EnlacePanel { href: string; texto: string }
export interface GrupoPanel { titulo: string; enlaces: EnlacePanel[] }

/** ¿En un teléfono se ve el panel en esta dirección? Si no, Manager ya tiene su pantalla. */
const esDelPanel = (href: string): boolean => {
  const u = new URL(href, 'https://admin.tentare.app');
  return pantallaEnMovil(u.pathname, u.searchParams) === null;
};

/** El menú del panel de este estudio (sus módulos ocultos incluidos), con sus vistas. */
export function gruposDelPanel(quien: QuienMira, menu: MenuDelEstudio, enApp = false): GrupoPanel[] {
  const ver = (ruta: string) => puedeVer(quien.rol, ruta);
  return seccionesDelMenu(menu.panelNuevo).map((s) => ({
    titulo: s.label ?? 'Tu estudio',
    enlaces: itemsDelMenu(s.items, ver, menu).flatMap((item) => {
      // Configuración tiene su propia pantalla, con sus categorías.
      if (item.href === '/configuracion') return [];
      const propio = { href: item.href, texto: item.label };
      // La vista de entrada solo se repite si la entrada del módulo tiene pantalla propia en Manager.
      const vistas = submenuDe(item.href, quien.rol, ver)
        .filter((v) => v.href !== item.href && !(v.porDefecto && esDelPanel(item.href)))
        .map((v) => ({ href: v.href, texto: `${item.label}: ${v.label}` }));
      return [propio, ...vistas].filter((e) => esDelPanel(e.href) && puedeAbrir(e.href, quien, enApp));
    }),
  })).filter((g) => g.enlaces.length > 0);
}

/** Lo que más se toca de pie, a un toque. */
const ATAJOS: ReadonlyArray<EnlacePanel & { tarjeta: TarjetaId }> = [
  { tarjeta: 'tipos-de-clase', texto: 'Tipos de clase', href: '/configuracion?tab=clases&abrir=tipos-de-clase' },
  { tarjeta: 'avisos-del-movil', texto: 'Notificaciones en el móvil', href: '/configuracion?tab=comunicacion&abrir=avisos-del-movil' },
  { tarjeta: 'correos-automaticos', texto: 'Correos automáticos', href: '/configuracion?tab=comunicacion&abrir=correos-automaticos' },
];

export function gruposDeConfiguracion(quien: QuienMira, enApp = false): GrupoPanel[] {
  const { rol } = quien;
  return [
    { titulo: 'Clases y avisos', enlaces: ATAJOS.filter((a) => tarjetaVisible(a.tarjeta, rol)).map(({ href, texto }) => ({ href, texto })) },
    {
      titulo: 'Toda la configuración',
      enlaces: [
        ...seccionesVisibles(rol).map((s) => ({ href: `/configuracion?tab=${s.id}`, texto: s.titulo })),
        // «Mi cuenta» ya está abajo, en la cuenta.
        ...externasVisibles(rol).filter((f) => f.id !== 'mi-cuenta').map((f) => ({ href: f.href, texto: f.titulo })),
      ],
    },
  ]
    // La misma puerta que el panel: a quien tiene una ruta cerrada no se le ofrece.
    .map((g) => ({ ...g, enlaces: g.enlaces.filter((e) => puedeAbrir(e.href, quien, enApp)) }))
    .filter((g) => g.enlaces.length > 0);
}
