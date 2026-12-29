import type { NombreSeccion } from '@/components/student/ui/IconoSeccion';

// Las secciones de la cabecera del estudio (diseño nuevo de la app). Puro: lo comparten la cabecera y el marco.
export const PESTANAS_ESTUDIO: Array<{ ruta: string; label: string; icono: NombreSeccion }> = [
  { ruta: '', label: 'Inicio', icono: 'seccion-inicio' },
  { ruta: '/reservar', label: 'Clases', icono: 'seccion-clases' },
  { ruta: '/comprar', label: 'Membresías', icono: 'seccion-bonos' },
  { ruta: '/comunidad', label: 'Comunidad', icono: 'seccion-comunidad' },
];

// Las demás salen solo si ESE estudio lo tiene (como en Momence): On Demand si lo ha encendido; Citas y Productos si
// tiene algo publicado; Eventos si hay alguno por venir; Tarjeta regalo si la vende.
export interface LoQueOfrece { citas?: boolean; eventos?: boolean; productos?: boolean; regalo?: boolean }

const PESTANA_ON_DEMAND = { ruta: '/ondemand', label: 'On Demand', icono: 'seccion-video' } as const;
export function pestanasDelEstudio(ondemand: boolean, o: LoQueOfrece = {}): Array<{ ruta: string; label: string; icono: NombreSeccion }> {
  const [inicio, clases, bonos, comunidad] = PESTANAS_ESTUDIO;
  return [
    inicio, clases,
    ...(o.citas ? [{ ruta: '/comprar?ver=servicio', label: 'Citas', icono: 'seccion-citas' as NombreSeccion }] : []),
    ...(o.eventos ? [{ ruta: '/comunidad?ver=eventos', label: 'Eventos', icono: 'seccion-eventos' as NombreSeccion }] : []),
    ...(ondemand ? [PESTANA_ON_DEMAND] : []),
    bonos,
    ...(o.productos ? [{ ruta: '/comprar?ver=producto', label: 'Productos', icono: 'seccion-productos' as NombreSeccion }] : []),
    ...(o.regalo ? [{ ruta: '/regalo', label: 'Tarjeta regalo', icono: 'seccion-regalo' as NombreSeccion }] : []),
    comunidad,
  ];
}

/** ¿Hay algún evento del tablón que aún no haya pasado? */
export function hayEventosPorVenir(posts: readonly { tipo: string; eventoFecha: string | null }[], ahoraMs: number): boolean {
  return posts.some((p) => p.tipo === 'EVENTO' && !!p.eventoFecha && Date.parse(p.eventoFecha) >= ahoraMs);
}

// Cinco: con seis de 64 px no caben en un iPhone de 390 y la fila se desbordaba.
export const MAX_PESTANAS = 5;
/** Qué se ve arriba cuando hay más secciones de las que caben: el resto va tras la «i». El orden no cambia. */
const PRIORIDAD = ['Inicio', 'Clases', 'Membresías', 'Comunidad', 'Citas', 'On Demand', 'Eventos', 'Productos', 'Tarjeta regalo'];
export function repartirPestanas<T extends { label: string }>(todas: T[]): { visibles: T[]; resto: T[] } {
  const caben = new Set([...todas].sort((a, b) => PRIORIDAD.indexOf(a.label) - PRIORIDAD.indexOf(b.label)).slice(0, MAX_PESTANAS));
  return { visibles: todas.filter((p) => caben.has(p)), resto: todas.filter((p) => !caben.has(p)) };
}
