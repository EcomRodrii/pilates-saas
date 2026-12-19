// Textos y listas de las clases online que comparten el panel y la app de la alumna.
import type { AccesoColeccion } from './acceso.ts';

export const ACCESOS: { valor: AccesoColeccion; titulo: string; detalle: string }[] = [
  { valor: 'CUOTA', titulo: 'Con una cuota activa', detalle: 'Quien tenga una mensualidad en vigor.' },
  { valor: 'PLANES', titulo: 'Con ciertos planes o bonos', detalle: 'Basta con tenerlo activo; ver no gasta sesiones.' },
  { valor: 'TODAS', titulo: 'Todas mis clientes', detalle: 'Cualquiera con ficha en tu estudio.' },
  { valor: 'PERSONAS', titulo: 'Personas concretas', detalle: 'Solo las que elijas a mano.' },
];

export function etiquetaAcceso(acceso: AccesoColeccion, nPlanes: number, nPersonas: number): string {
  if (acceso === 'TODAS') return 'Todos los clientes';
  if (acceso === 'CUOTA') return 'Con cuota activa';
  if (acceso === 'PLANES') return nPlanes === 1 ? '1 plan' : `${nPlanes} planes`;
  return nPersonas === 1 ? '1 persona' : `${nPersonas} personas`;
}

export const ZONAS = ['Espalda', 'Cuello y hombros', 'Abdomen', 'Piernas', 'Glúteos', 'Pies', 'Cuerpo entero'] as const;
export const MATERIALES = ['Sin material', 'Esterilla', 'Reformer', 'Silla', 'Pelota', 'Bandas'] as const;
export const NIVELES = [
  { valor: 'TODOS', titulo: 'Todos los niveles' },
  { valor: 'PRINCIPIANTE', titulo: 'Principiante' },
  { valor: 'MEDIO', titulo: 'Intermedio' },
  { valor: 'AVANZADO', titulo: 'Avanzado' },
] as const;

/** «1 h 12 min», «18 min»; null si no se sabe. */
export function duracionLegible(minutos: number | null | undefined): string | null {
  if (!minutos || minutos <= 0) return null;
  const h = Math.floor(minutos / 60), m = minutos % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** La miniatura pública de YouTube (solo para el panel: la alumna ve la portada que se le entrega). */
export function miniaturaYouTube(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}
