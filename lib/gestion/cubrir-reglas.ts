// Quién puede cubrir una clase, en Tentare Manager. Puro y sin `@/` (cubrir-reglas.test.ts).
//
// El orden lo pone el motor del panel y no cambia cuando alguien contesta: quien ya ha dicho que no sigue en su sitio.
// Aquí se quita de las que se ofrecen y se dice, para que nadie le ponga a su nombre una clase que no puede dar.

import { ultimaRespuestaDe, type ContactoFila } from '../sustituciones/traza.ts';

export interface Candidata { id: string; nombre: string; motivo: string | null }
export type FilaRanking = { instructor_id: string; nombre?: string; motivos?: string[] };

export interface QuienCubre {
  candidatas: Candidata[];
  /** Quienes ya han dicho que no a esta clase. */
  noPueden: string[];
  /** Aún no se ha mirado quién puede. */
  sinMirar: boolean;
}

export function quienCubre(ranking: readonly FilaRanking[] | null, contactos: readonly ContactoFila[]): QuienCubre {
  const dijoNo = (id: string) => ultimaRespuestaDe(contactos.filter((c) => c.instructor_id === id)) === 'rechazado';
  const todas = (ranking ?? []).filter((c) => c.nombre).map((c) => ({ id: c.instructor_id, nombre: c.nombre!, motivo: c.motivos?.[0] ?? null }));
  return { candidatas: todas.filter((c) => !dijoNo(c.id)), noPueden: todas.filter((c) => dijoNo(c.id)).map((c) => c.nombre), sinMirar: ranking === null };
}

const lista = new Intl.ListFormat('es');

export function textoCubrir({ candidatas, noPueden, sinMirar }: QuienCubre): string {
  const que = candidatas.length > 0 ? 'Elige quién la da'
    : sinMirar ? 'Todavía estamos buscando a alguien'
      : noPueden.length > 0 ? 'No queda nadie más con hueco' : 'Nadie del equipo tiene hueco a esa hora';
  if (noPueden.length === 0) return que;
  return `${que}. ${lista.format(noPueden)} ya ${noPueden.length === 1 ? 'ha dicho que no puede' : 'han dicho que no pueden'}.`;
}
