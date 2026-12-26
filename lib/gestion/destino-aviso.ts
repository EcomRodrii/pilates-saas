// A qué pantalla de Tentare Manager lleva un aviso del equipo. Sus enlaces son los del panel (`/calendario?sesion=…`) o
// los de la app del estudio (`/portal/<slug>/equipo/…`), que dentro de la app Manager no se abren.
// Puro y sin `@/` (destino-aviso.test.ts).

import { ANCLA_DECIDIR } from '../estado-estudio.ts';
import { INICIO_MANAGER } from './rutas.ts';

/** Las tarjetas del Inicio del panel que tienen pantalla en Manager. */
const EN_INICIO = [
  [ANCLA_DECIDIR.plazasFijasPorDecidir, '/manager/por-aprobar'],
  [ANCLA_DECIDIR.seriesPorRenovar, '/manager/renovar'],
] as const;

const id = (valor: string | null | undefined) => (valor && /^[\w-]+$/.test(valor) ? valor : null);

/**
 * El mismo aviso, tocado desde la campana: su pantalla, o `null` si no tiene o si quien mira no puede abrirla. Así no
 * se ofrece un toque que deja en el mismo sitio.
 */
export function pantallaDelAviso(ruta: string | null, puede: { equipo: boolean; negocio: boolean; personal: boolean }): string | null {
  const destino = rutaDeManagerDelAviso(ruta);
  if (destino === INICIO_MANAGER) return null;
  if (destino === '/manager/cobros' || destino === '/manager/informes') return puede.negocio ? destino : null;
  if (destino === '/manager/equipo') return puede.personal ? destino : null;
  if (destino === '/manager/por-aprobar' || destino === '/manager/renovar') return puede.equipo ? destino : null;
  return destino;
}

/** Lo que no tiene pantalla propia en Manager acaba en Hoy, donde está la campana con el aviso entero. */
export function rutaDeManagerDelAviso(ruta: string | null): string {
  if (!ruta) return INICIO_MANAGER;
  const { pathname, searchParams, hash } = new URL(ruta, 'https://admin.tentare.app');
  const [seccion, segundo, ...resto] = pathname.split('/').filter(Boolean);
  switch (seccion) {
    case 'calendario': {
      const clase = id(searchParams.get('sesion'));
      return clase ? `/manager/clase/${clase}` : '/manager/agenda';
    }
    case 'clientas': {
      const cliente = id(segundo);
      return cliente ? `/manager/clientes/${cliente}` : '/manager/clientes';
    }
    case 'cobros': return '/manager/cobros';
    // Una clase sin quien la dé: en Equipo se elige a la sustituta.
    case 'sustituciones': return '/manager/equipo';
    case 'equipo': return segundo ? INICIO_MANAGER : '/manager/equipo';
    case 'rendimiento': return '/manager/informes';
    case 'dashboard': return EN_INICIO.find(([ancla]) => ancla === hash.slice(1))?.[1] ?? INICIO_MANAGER;
    case 'portal': return resto[0] === 'equipo' && resto[1] === 'agenda' ? '/manager/agenda' : INICIO_MANAGER;
    default: return INICIO_MANAGER;
  }
}
