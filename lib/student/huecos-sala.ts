// Los sitios (camas, reformers, esterillas) que se pueden elegir en una sala. Puro y sin imports.
//
// Una sola regla para quien la necesita: la hoja de la ficha (`huecosDeClase`, para dejar elegir sitio) y la proyección
// del horario (`salaConSitios`, para NO ofrecer «Reservar» desde la fila: elegir sitio solo se hace desde la ficha).

/** Los sitios activos de esa sala. Un sitio sin `activo` cuenta (lo de siempre); uno con `activo: false`, no. */
export function spotsActivosDeLaSala<T extends { salaId: string; activo?: boolean | null }>(spots: readonly T[] | null | undefined, salaId: string): T[] {
  return (spots ?? []).filter((s) => s.salaId === salaId && s.activo !== false);
}

/** ¿Hay que elegir sitio? Con todos los del mapa cogidos y aforo libre, no se puede exigir uno: lo asigna el estudio. */
export function pideHueco<H extends { spots: readonly { id: string }[]; ocupados: ReadonlySet<string> }>(h: H | null | undefined): h is H {
  return !!h && h.spots.some((s) => !h.ocupados.has(s.id));
}

/** Le han quitado la que tenía elegida y era la última del mapa: se le dice antes de seguir, no se decide por ella. */
export const SIN_MAS_PLAZAS = 'Tu plaza se acaba de ocupar y no quedan más en el mapa. Si sigues, vienes sin plaza asignada.';
