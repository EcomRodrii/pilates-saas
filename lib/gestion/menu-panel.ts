// Lo que el panel tiene y Manager no pinta con pantalla propia, para ofrecerlo en el móvil: abre la pantalla real del panel
// dentro del marco del móvil. Sale de las mismas fuentes que el menú del panel y que Configuración (sus roles incluidos),
// así que no hay una segunda lista de permisos.
//
// Puro (sin `@/`): menu-panel.test.ts.

import type { ElementType } from 'react';
import { seccionesDelMenu } from '../nav-panel-nuevo.ts';
import { itemsDelMenu, type MenuDelEstudio } from '../modulos/items-del-menu.ts';
import { submenuDe } from '../nav-submenus.ts';
import { externasVisibles, hrefDeTarjeta, seccionesVisibles } from '../configuracion/destino.ts';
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

export interface ModuloMovil extends EnlacePanel { icono: ElementType; vistas: EnlacePanel[] }
export interface SeccionMovil { titulo: string | null; modulos: ModuloMovil[] }

/**
 * El menú del ordenador, entero, para el teléfono con las pantallas del panel (piloto): cada módulo con su icono y sus vistas
 * debajo. Mismas fuentes, módulos ocultos y permisos que el menú lateral.
 */
export function menuParaMovil(quien: QuienMira, menu: MenuDelEstudio, enApp = false): SeccionMovil[] {
  const ver = (ruta: string) => puedeVer(quien.rol, ruta);
  const abre = (e: EnlacePanel) => puedeAbrir(e.href, quien, enApp);
  return seccionesDelMenu(menu.panelNuevo).map((s) => ({
    titulo: s.label ?? null,
    modulos: itemsDelMenu(s.items, ver, menu).map((item) => ({
      href: item.href, texto: item.href === '/dashboard' ? 'Hoy' : item.label, icono: item.icon,
      vistas: (item.href === '/configuracion'
        ? gruposDeConfiguracion(quien, enApp).at(-1)?.enlaces ?? []
        : submenuDe(item.href, quien.rol, ver).map((v) => ({ href: v.href, texto: v.label }))
      ).filter(abre),
    })).filter(abre),
  })).filter((s) => s.modulos.length > 0);
}

/**
 * Los ajustes que se tocan desde el móvil, a un toque y agrupados por lo que se quiere hacer. El resto, en la lista entera.
 * Horario, salas y cerrar el centro no van aquí: ya tienen su fila en «Tu estudio» (`TuEstudio`), y desde su hoja se llega
 * a la del panel.
 */
const ATAJOS: ReadonlyArray<{ titulo: string; tarjetas: ReadonlyArray<readonly [TarjetaId, string]> }> = [
  { titulo: 'Clases y horario', tarjetas: [
    ['tipos-de-clase', 'Tipos de clase'], ['horario-de-citas', 'Horario de citas'],
  ] },
  { titulo: 'Reservas', tarjetas: [['reservar', 'Cómo reservan'], ['cancelar-y-recuperar', 'Cancelar y recuperar'], ['lista-de-espera', 'Lista de espera']] },
  { titulo: 'Cobros y bonos', tarjetas: [['cuando-se-cobra-la-cuota', 'Cuándo se cobra la cuota'], ['integracion-stripe', 'Cobro con tarjeta'], ['codigos-descuento', 'Códigos de descuento']] },
  { titulo: 'Avisos', tarjetas: [['avisos-del-movil', 'Notificaciones en el móvil'], ['correos-automaticos', 'Correos automáticos']] },
];

export function gruposDeConfiguracion(quien: QuienMira, enApp = false): GrupoPanel[] {
  const { rol } = quien;
  return [
    ...ATAJOS.map(({ titulo, tarjetas }) => ({ titulo, enlaces: tarjetas.filter(([id]) => tarjetaVisible(id, rol)).map(([id, texto]) => ({ href: hrefDeTarjeta(id), texto })) })),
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
