import { capturar } from '@/lib/analytics';
import { eventoAsistencia } from './evento-asistencia';

/**
 * Mide un «Asistió» o un «deshacer» de la instructora que ha cambiado algo (ver `asistencia_marcada` en
 * `lib/analytics-eventos.ts`). Nunca lanza ni retrasa la respuesta: `capturar` envía después.
 */
export function medirAsistencia(
  studioId: string,
  r: { cambio: boolean; clase: { inicio: string } },
  accion: 'asistio' | 'deshacer',
  via: 'lista' | 'qr',
  ahoraMs: number = Date.now(),
): void {
  const evento = eventoAsistencia(r, accion, via, ahoraMs);
  if (evento) capturar(studioId, evento);
}
