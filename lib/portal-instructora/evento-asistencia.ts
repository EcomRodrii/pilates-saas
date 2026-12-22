import type { EventoAnalitica } from '../analytics-eventos.ts';

// El evento `asistencia_marcada` de un toque de la instructora, sin enviarlo (lo envía
// `medir-asistencia.ts`). Aparte y con imports relativos para que lo pruebe `node --test`.

/**
 * Solo si el toque cambió algo: un «Asistió» repetido o un «deshacer» sobre una reserva que ya estaba
 * por marcar no son uso. `minutos_desde_inicio` es negativo antes de empezar la clase.
 */
export function eventoAsistencia(
  r: { cambio: boolean; clase: { inicio: string } },
  accion: 'asistio' | 'deshacer',
  via: 'lista' | 'qr',
  ahoraMs: number,
): Extract<EventoAnalitica, { nombre: 'asistencia_marcada' }> | null {
  if (!r.cambio) return null;
  const inicio = Date.parse(r.clase.inicio);
  if (Number.isNaN(inicio)) return null;
  return {
    nombre: 'asistencia_marcada',
    // `+ 0` evita un «-0» cuando se marca justo a la hora.
    props: { accion, via, minutos_desde_inicio: Math.round((ahoraMs - inicio) / 60_000) + 0 },
  };
}
