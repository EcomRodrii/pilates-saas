// «Para decidir» en Tentare Manager: a dónde lleva cada cosa que espera a la propietaria.
//
// Las líneas (qué son, cuántas y su texto) las hace el panel (`lib/estado-estudio.ts`) y aquí no se tocan. Lo que
// ya tiene pantalla en Manager abre esa pantalla; lo demás, su sitio en el panel. En la app de iOS no se salta al
// panel (Apple no deja enseñar pantallas de compra): allí esas líneas se leen, pero no se pulsan.
//
// Puro (sin `@/`): decidir.test.ts.

import { ANCLA_DECIDIR, pantallaDeAncla, type LineaEstado } from '../estado-estudio.ts';

const EN_MANAGER: Partial<Record<string, string>> = {
  sustitucionesPorDecidir: '/manager/equipo',
  recibosFallidos: '/manager/cobros',
  renovacionesSinCobro: '/manager/cobros',
  reservasPorAprobar: '/manager/por-aprobar',
};

/** Elegir plan es una compra: Apple no la deja ni nombrar dentro de la app. */
export const visibleEnLaApp = (l: Pick<LineaEstado, 'href'>): boolean => !l.href?.startsWith('/suscripcion');

export interface Destino { href: string; fuera: boolean }

export function destinoDecidir(l: Pick<LineaEstado, 'id' | 'href'>, puede: { negocio: boolean; personal: boolean }): Destino {
  const dentro = EN_MANAGER[l.id];
  if (dentro && (dentro === '/manager/por-aprobar' || (dentro === '/manager/cobros' ? puede.negocio : puede.personal))) return { href: dentro, fuera: false };
  if (l.href) return { href: l.href, fuera: true };
  const ancla = ANCLA_DECIDIR[l.id as keyof typeof ANCLA_DECIDIR];
  const pantalla = ancla ? pantallaDeAncla(ancla) : null;
  return { href: pantalla ? `${pantalla}#${ancla}` : '/dashboard', fuera: true };
}
