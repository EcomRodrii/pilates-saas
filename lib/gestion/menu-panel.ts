// Todo lo del panel en el menú «Más» del móvil: las mismas secciones, submenús y permisos que el menú del ordenador
// (`nav-panel-nuevo.ts`, `nav-submenus.ts`, `modulos/menu.ts`). Aquí solo se dice cuáles son una pantalla de Manager.
// Relativos y con extensión: lo prueba `node --test` (menu-panel.test.ts).

import type { LucideIcon } from 'lucide-react';
import { ordenarItemsMenu } from '../layout-runtime.ts';
import { activoEnModulos } from '../modulos/menu.ts';
import type { NavItemDef } from '../nav-config.ts';
import { seccionesDelMenu } from '../nav-panel-nuevo.ts';
import { submenuDe } from '../nav-submenus.ts';
import { puedeVer } from '../permisos-reglas.ts';
import { decisionEnAppManager } from '../app-manager/reglas.ts';
import { capacidadesDe, type RolGestion } from './actor-reglas.ts';
import { coincide } from './buscar-reglas.ts';

/** Lo que el estudio ha elegido en Módulos y en «Tu menú» (`/api/layout`). */
export interface MenuDelEstudio { ocultos: string[]; activados: string[]; orden: string[] }
export const MENU_DE_SERIE: MenuDelEstudio = { ocultos: [], activados: [], orden: [] };

export interface Destino { href: string; texto: string }
export interface SeccionMenu extends Destino {
  Icono: LucideIcon;
  /** Sus otras vistas. Vacío: se va directo. */
  hijos: Destino[];
  alias: readonly string[];
}
export interface GrupoMenu { titulo: string | null; secciones: SeccionMenu[] }

/** Las que ya van arriba del todo del menú y en la barra: de ellas solo se listan sus otras vistas. */
const EN_LA_BARRA: Record<string, string> = { '/calendario': '/manager/agenda', '/clientas': '/manager/clientes' };

/** La pantalla de Manager de una sección, si la tiene y este rol la ve; si no, la del panel. */
function pantallaDe(href: string, rol: RolGestion): { ruta: string; propia: boolean } {
  const { negocio, personal } = capacidadesDe(rol);
  if (href === '/equipo' && personal) return { ruta: '/manager/equipo', propia: true };
  if ((href === '/cobros' || href === '/informes') && negocio) return { ruta: `/manager${href}`, propia: true };
  // Recepción cobra pero no ve el negocio: directa a quién debe.
  return { ruta: href === '/cobros' ? '/cobros?tab=deudas' : href, propia: false };
}

/** Las otras vistas de una sección; con pantalla en Manager, esa hace de resumen y la del panel no se repite. */
function hijosDe(item: NavItemDef, rol: RolGestion, ver: (ruta: string) => boolean): Destino[] {
  const suyos = submenuDe(item.href, rol, ver).map((s) => ({ href: s.href, texto: s.label }));
  const { ruta, propia } = pantallaDe(item.href, rol);
  const hijos = propia ? [{ href: ruta, texto: item.href === '/equipo' ? 'Equipo' : 'Resumen' }, ...suyos.filter((s) => s.href !== item.href)] : suyos;
  return hijos.length > 1 ? hijos : [];
}

/** El menú de esta persona en este estudio, por grupos. La instructora no tiene: su panel es Manager entero. */
export function menuDelEquipo({ rol, estudio, enApp }: { rol: RolGestion; estudio: MenuDelEstudio; enApp: boolean }): GrupoMenu[] {
  const ver = (ruta: string) => puedeVer(rol, ruta) && !(enApp && decisionEnAppManager(ruta, 'GET'));
  return seccionesDelMenu(true).map((s) => ({
    titulo: s.label ?? null,
    secciones: ordenarItemsMenu(
      s.items.filter((i) => i.href !== '/dashboard' && !(i.href in EN_LA_BARRA) && ver(i.href) && activoEnModulos(i.href, estudio)),
      estudio.orden,
    ).map((i) => ({ href: pantallaDe(i.href, rol).ruta, texto: i.label, Icono: i.icon, hijos: hijosDe(i, rol, ver), alias: i.alias ?? [] })),
  })).filter((g) => g.secciones.length > 0);
}

/** Las otras vistas de una sección del panel: lo que no es su pantalla principal. */
export const vistasDe = (href: string, rol: RolGestion): Destino[] =>
  submenuDe(href, rol, (ruta) => puedeVer(rol, ruta)).filter((s) => s.href !== href).map((s) => ({ href: s.href, texto: s.label }));

/** Las del calendario y las de los clientes (plazas libres, importar…), para colgarlas de su pestaña. */
export const vistasDeLaBarra = (rol: RolGestion): Record<string, Destino[]> =>
  Object.fromEntries(Object.entries(EN_LA_BARRA).map(([href, manager]) => [manager, vistasDe(href, rol)]));

/** Para «Buscar»: las secciones y vistas que responden a lo escrito, también por su nombre de antes. */
export function buscarSecciones(grupos: readonly GrupoMenu[], q: string, tope = 6): Destino[] {
  const salen = new Map<string, Destino>();
  for (const s of grupos.flatMap((g) => g.secciones)) {
    if (coincide(q, s.texto, ...s.alias)) salen.set(s.href, { href: s.href, texto: s.texto });
    for (const h of s.hijos) if (h.href !== s.href && coincide(q, s.texto, h.texto)) salen.set(h.href, { href: h.href, texto: `${s.texto} · ${h.texto}` });
  }
  return [...salen.values()].slice(0, tope);
}
