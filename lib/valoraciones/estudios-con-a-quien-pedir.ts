// Qué estudios tienen de verdad a quién pedir una valoración. Sin `@/`: lo prueba `node --test`.
//
// Cada id que sale de aquí es un run de Inngest (y sus steps). Una clase que no se puede pedir NUNCA se
// marca (`valoracion_pedida_en` sigue nulo), así que sin estos filtros se vuelve a avisar cada 10 min
// durante 48 h. Pasó con los estudios que tienen los dos canales apagados: miles de runs al día.
import { destinatariasValoracion, type ReservaMin, type SocioMin } from './destinatarias.ts';
import { ajustesDeValoracion, sinValoraciones } from './elegibilidad.ts';

export interface EstudioAjustes { id: string; pedir_valoracion_por_email?: boolean | null; app_pide_valoracion?: boolean | null }

/** Estudios que piden valoraciones por algún canal. */
export function estudiosQuePiden<E extends EstudioAjustes>(estudios: E[]): E[] {
  return estudios.filter((e) => !sinValoraciones(ajustesDeValoracion(e)));
}

/** De esos, los que tienen una clase con alguien que asistió y a quien se le puede pedir. */
export function estudiosConAQuienPedir(
  estudios: { id: string }[],
  clases: { id: string; studio_id: string }[],
  asistencias: (ReservaMin & { sesion_id: string })[],
  socios: SocioMin[],
): { id: string }[] {
  const estudioDeClase = new Map(clases.map((c) => [c.id, c.studio_id]));
  const conAlguien = new Set<string>();
  for (const a of asistencias) {
    const estudio = estudioDeClase.get(a.sesion_id);
    if (estudio && destinatariasValoracion([a], socios).length > 0) conAlguien.add(estudio);
  }
  return estudios.filter((e) => conAlguien.has(e.id)).map((e) => ({ id: e.id }));
}
