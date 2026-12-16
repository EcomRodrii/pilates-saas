import type { NombreIcono } from '@/components/student/ui/Icono';

// Las secciones de la cabecera del estudio (diseño nuevo de la app). Puro: lo comparten la cabecera y el marco.
export const PESTANAS_ESTUDIO: Array<{ ruta: string; label: string; icono: NombreIcono }> = [
  { ruta: '', label: 'Inicio', icono: 'inicio' },
  { ruta: '/reservar', label: 'Clases', icono: 'calendario' },
  { ruta: '/bonos', label: 'Bonos', icono: 'bono' },
  { ruta: '/comunidad', label: 'Comunidad', icono: 'instructoras' },
];

// «On Demand» solo si el estudio lo ha encendido (Clases online en el panel): va antes de Bonos, como en la maqueta aprobada.
const PESTANA_ON_DEMAND = { ruta: '/ondemand', label: 'On Demand', icono: 'reproducir' } as const;
export const pestanasDelEstudio = (ondemand: boolean) => (ondemand
  ? [PESTANAS_ESTUDIO[0], PESTANAS_ESTUDIO[1], PESTANA_ON_DEMAND, ...PESTANAS_ESTUDIO.slice(2)]
  : PESTANAS_ESTUDIO);

