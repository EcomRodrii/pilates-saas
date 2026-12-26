// Un estudio recién creado termina de montarse en el panel, también desde el teléfono: Manager no tiene su bienvenida ni la
// lista «Pon en marcha tu estudio», que acaba con la primera reserva. Aquí se decide qué le falta; la bienvenida se abre
// sola (`ShellManager`) y la lista es una línea en «Hoy». Sin `@/` (alta-en-panel.test.ts).

import { debeObservar } from '../analitica/hitos.ts';

/** La lista del panel. A quien no ha pasado la bienvenida, el panel se la pone delante en cualquier pantalla. */
export const PUESTA_EN_MARCHA = '/primeros-pasos';

export type Alta = 'bienvenida' | 'pasos' | null;

/** Lo que le falta a este estudio. `sin-saber`: depende de si ya tiene alguna reserva. Pasado su primer mes no se mira. */
export function altaSegun(p: { rol: string; bienvenidaVistaEn: string | null; creadoEn: string | null; ahora: Date }): 'bienvenida' | 'sin-saber' | null {
  if (p.rol !== 'PROPIETARIO') return null;
  if (!p.bienvenidaVistaEn) return 'bienvenida';
  return debeObservar(p) ? 'sin-saber' : null;
}
