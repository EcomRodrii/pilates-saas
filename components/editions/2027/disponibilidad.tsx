import type { Disponibilidad as D } from '@/lib/editions/2027/contenido';

/** La etiqueta que dice, sin adornos, quién tiene cada novedad y si hay que encenderla. */
export function Disponibilidad({ d }: { d: D }) {
  if (d.tipo === 'todos') return <span className="fe-disp" data-tipo="todos">Para todos los estudios</span>;
  if (d.tipo === 'app-store') return <span className="fe-disp" data-tipo="app-store">Ya en el App Store</span>;
  // Un solo hijo de texto: con «Lo activas tú» y el <small> como hermanos, el flex los partía en dos columnas estrechas.
  return <span className="fe-disp" data-tipo="activa"><span>Lo activas tú <small>· {d.donde}</small></span></span>;
}
