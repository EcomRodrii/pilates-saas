// «Para decidir» en Tentare Manager: a dónde lleva cada cosa que espera a la propietaria.
//
// Las líneas (qué son, cuántas y su texto) las hace el panel (`lib/estado-estudio.ts`) y aquí no se tocan. Lo que tiene
// pantalla en Manager la abre; lo demás, la tarjeta del panel donde se decide, que en el móvil lleva el mismo marco.
//
// Puro (sin `@/`): decidir.test.ts.

import { ANCLA_DECIDIR, type LineaEstado } from '../estado-estudio.ts';
import { pantallaDeDecidir, puedeAbrir, rutaDeManagerDelAviso, type QuienMira } from './destino-aviso.ts';

/** En el panel, Sustituciones; en Manager, arriba de Equipo. */
const EN_MANAGER: Partial<Record<string, string>> = { sustitucionesPorDecidir: '/manager/equipo' };

/** Elegir plan es una compra: Apple no la deja ni nombrar dentro de la app. */
export const visibleEnLaApp = (l: Pick<LineaEstado, 'href'>): boolean => !l.href?.startsWith('/suscripcion');

/** Su pantalla, o `null` si quien mira no puede abrirla. */
export function destinoDecidir(l: Pick<LineaEstado, 'id' | 'href'>, quien: QuienMira, enApp = false): string | null {
  // La clase con la plaza libre se abre en Manager: ahí está «Ofrecer plaza».
  const ruta = EN_MANAGER[l.id] ?? (l.id === 'plazasPorDar' ? rutaDeManagerDelAviso(l.href) : l.href) ?? pantallaDeDecidir(ANCLA_DECIDIR[l.id] ?? '');
  return ruta && puedeAbrir(ruta, quien, enApp) ? ruta : null;
}
