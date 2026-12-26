// «Para decidir» en Tentare Manager: a dónde lleva cada cosa que espera a la propietaria.
//
// Las líneas (qué son, cuántas y su texto) las hace el panel (`lib/estado-estudio.ts`) y aquí no se tocan. Lo que
// tiene pantalla en Manager la abre. Lo demás se lee y se dice dónde se hace: Manager no manda nunca al panel, que en
// el móvil es otra aplicación (decisión de Marcos, 26-dic-2026).
//
// Puro (sin `@/`): decidir.test.ts.

import type { LineaEstado } from '../estado-estudio.ts';

const EN_MANAGER: Partial<Record<string, string>> = {
  sustitucionesPorDecidir: '/manager/equipo',
  recibosFallidos: '/manager/cobros',
  renovacionesSinCobro: '/manager/cobros',
  reservasPorAprobar: '/manager/por-aprobar',
  plazasFijasPorDecidir: '/manager/por-aprobar',
  seriesPorRenovar: '/manager/renovar',
};

/** Elegir plan es una compra: Apple no la deja ni nombrar dentro de la app. */
export const visibleEnLaApp = (l: Pick<LineaEstado, 'href'>): boolean => !l.href?.startsWith('/suscripcion');

/** Su pantalla de Manager, o `null` si no la tiene o quien mira no puede abrirla. */
export function destinoDecidir(l: Pick<LineaEstado, 'id'>, puede: { negocio: boolean; personal: boolean }): string | null {
  const ruta = EN_MANAGER[l.id];
  if (!ruta) return null;
  if (ruta === '/manager/cobros') return puede.negocio ? ruta : null;
  if (ruta === '/manager/equipo') return puede.personal ? ruta : null;
  return ruta;
}
