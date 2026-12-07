// «Explorar estudios» de la app: el buscador abierto para quien todavía no tiene estudio (o quiere otro).
//
// SOLO salen los estudios que han encendido «Aparecer en el buscador de Tentare» (`studios.visible_en_network`) y que tienen la
// página abierta: sin su permiso no se lista a nadie, y con la página oculta su ficha da 404. Puro: lo prueba `node --test`.

import { sinTildes } from './texto.ts';

/** El interruptor de despliegue de la entrada nueva. Apagado de serie: la app publicada carga la web en vivo. */
export const entradaNuevaActiva = () => process.env.NEXT_PUBLIC_APP_ENTRADA_NUEVA === 'on';

export interface FilaExplorar {
  slug: string | null;
  nombre: string | null;
  ciudad: string | null;
  pagina_publica_oculta: boolean | null;
}

export function listables<T extends FilaExplorar>(filas: readonly T[]): (T & { slug: string })[] {
  return filas.filter((f): f is T & { slug: string } => !!f.slug && f.pagina_publica_oculta !== true);
}

/** Sin tildes ni mayúsculas, en el nombre o en la ciudad. */
export function filtrarExplorar<T extends { nombre: string; ciudad: string | null }>(
  estudios: readonly T[], texto: string, ciudad: string | null,
): T[] {
  const q = sinTildes(texto.trim());
  const c = ciudad ? sinTildes(ciudad.trim()) : null;
  return estudios.filter((e) => {
    if (c && sinTildes((e.ciudad ?? '').trim()) !== c) return false;
    return !q || sinTildes(e.nombre).includes(q) || sinTildes(e.ciudad ?? '').includes(q);
  });
}

/** Las ciudades que hay, sin repetir (aunque una venga con tilde y otra sin ella), en orden alfabético. */
export function ciudadesDe(estudios: readonly { ciudad: string | null }[]): string[] {
  const porClave = new Map<string, string>();
  for (const e of estudios) {
    const c = (e.ciudad ?? '').trim();
    if (c && !porClave.has(sinTildes(c))) porClave.set(sinTildes(c), c);
  }
  return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

export type Disciplina = 'reformer' | 'mat' | 'yoga' | 'hiit' | 'maquina';
export const NOMBRE_DISCIPLINA: Record<Disciplina, string> = { reformer: 'Reformer', mat: 'Mat', yoga: 'Yoga', maquina: 'Máquina', hiit: 'Fuerza' };

export interface ClaseProxima { nombre: string; inicio: string; disciplina: Disciplina | null; foto: string }

const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const HORA = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
const SEMANA = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short' });

/** «Hoy 18:00», «Mañana 09:30», «jue 18:00», siempre en la hora de Madrid y no en la del servidor ni la del móvil. */
export function cuandoClase(inicio: string, ahora: Date = new Date()): string {
  const d = new Date(inicio);
  const dia = DIA.format(d);
  const hoy = DIA.format(ahora);
  // Se suma sobre el mediodía del día de hoy para que el cambio de hora no salte ni repita un día.
  const manana = DIA.format(new Date(new Date(`${hoy}T12:00:00Z`).getTime() + 86_400_000));
  const cuando = dia === hoy ? 'Hoy' : dia === manana ? 'Mañana' : SEMANA.format(d).replace('.', '');
  return `${cuando} ${HORA.format(d)}`;
}
