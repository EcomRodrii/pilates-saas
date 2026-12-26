// A dónde lleva un aviso del equipo en Tentare Manager. Sus enlaces son los del panel (`/calendario?sesion=…`) o los de la
// app del estudio (`/portal/<slug>/equipo/…`). Si Manager tiene esa pantalla, se abre la suya; si no, la del panel, que en
// el móvil lleva el mismo marco (`direcciones.ts`).
// Puro y sin `@/` (destino-aviso.test.ts).

import { ANCLA_DECIDIR, pantallaDeAncla } from '../estado-estudio.ts';
import { decisionEnAppManager } from '../app-manager/reglas.ts';
import { puedeVer } from '../permisos-reglas.ts';
import type { RolGestion } from './actor-reglas.ts';
import { INICIO_MANAGER } from './rutas.ts';

/** Lo que espera una decisión y se decide en una pantalla propia. */
const CON_PANTALLA = [
  [ANCLA_DECIDIR.plazasFijasPorDecidir, '/manager/por-aprobar'],
  [ANCLA_DECIDIR.reservasPorAprobar, '/manager/por-aprobar'],
  [ANCLA_DECIDIR.seriesPorRenovar, '/manager/renovar'],
  // Los avisos de una apertura salen arriba de la puesta en marcha (`apertura-en-movil.tsx`).
  [ANCLA_DECIDIR.alertasApertura, `/primeros-pasos#${ANCLA_DECIDIR.alertasApertura}`],
] as const;

/**
 * La tarjeta `#decidir-…` del panel, abierta: están en Cobros, Calendario y Mensajería. `decidir=1` no lo lee nadie: hace
 * que esa dirección no sea la de la pantalla de Manager (`pantallaEnMovil`).
 */
export function pantallaDeDecidir(ancla: string): string | null {
  const propia = CON_PANTALLA.find(([a]) => a === ancla)?.[1];
  if (propia) return propia;
  const panel = pantallaDeAncla(ancla);
  return panel && `${panel}?decidir=1#${ancla}`;
}

export interface QuienMira { rol: RolGestion; capacidades: { equipo: boolean; negocio: boolean; personal: boolean } }

/** ¿Puede abrir esta pantalla quien mira? Así no se ofrece un toque que le devuelva al mismo sitio. */
export function puedeAbrir(ruta: string, { rol, capacidades }: QuienMira, enApp = false): boolean {
  const { pathname } = new URL(ruta, 'https://admin.tentare.app');
  if (/^\/manager\/(cobros|informes)$/.test(pathname)) return capacidades.negocio;
  if (/^\/manager\/equipo(\/|$)/.test(pathname)) return capacidades.personal;
  if (/^\/manager\/(por-aprobar|renovar|membresias)$/.test(pathname)) return capacidades.equipo;
  if (pathname.startsWith('/manager/')) return true;
  return puedeVer(rol, pathname) && !(enApp && decisionEnAppManager(pathname, 'GET'));
}

/** El mismo aviso, tocado desde la campana: su pantalla, o `null` si no lleva a ninguna o quien mira no puede abrirla. */
export function pantallaDelAviso(ruta: string | null, quien: QuienMira, enApp = false): string | null {
  const destino = rutaDeManagerDelAviso(ruta);
  return destino !== INICIO_MANAGER && puedeAbrir(destino, quien, enApp) ? destino : null;
}

const id = (valor: string | null | undefined) => (valor && /^[\w-]+$/.test(valor) ? valor : null);

/** La pantalla de un aviso. Sin saber cuál es, Hoy, donde está la campana con el aviso entero. */
export function rutaDeManagerDelAviso(ruta: string | null): string {
  if (!ruta?.startsWith('/')) return INICIO_MANAGER;
  const { origin, pathname, search, searchParams, hash } = new URL(ruta, 'https://admin.tentare.app');
  if (origin !== 'https://admin.tentare.app') return INICIO_MANAGER;
  const [seccion, segundo, ...resto] = pathname.split('/').filter(Boolean);
  const delPanel = `${pathname}${search}${hash}`;
  switch (seccion) {
    case undefined: return INICIO_MANAGER;
    case 'manager': return pathname;
    case 'calendario': {
      const clase = id(searchParams.get('sesion'));
      return clase ? `/manager/clase/${clase}` : segundo ? delPanel : '/manager/agenda';
    }
    case 'clientas': {
      if (!segundo) return search ? delPanel : '/manager/clientes';
      const cliente = id(segundo);
      return cliente && !searchParams.has('pestana') ? `/manager/clientes/${cliente}` : delPanel;
    }
    case 'cobros': return search ? delPanel : '/manager/cobros';
    // Una clase sin quien la dé: en Equipo se elige a la sustituta.
    case 'sustituciones': return '/manager/equipo';
    case 'equipo': return segundo || search ? delPanel : '/manager/equipo';
    case 'informes': return search ? delPanel : '/manager/informes';
    case 'productos': return segundo || search || hash ? delPanel : '/manager/membresias';
    case 'configuracion': return segundo || search || hash ? delPanel : '/manager/ajustes';
    case 'dashboard': return pantallaDeDecidir(hash.slice(1)) ?? INICIO_MANAGER;
    case 'portal': return resto[0] === 'equipo' && resto[1] === 'agenda' ? '/manager/agenda' : INICIO_MANAGER;
    default: return delPanel;
  }
}
