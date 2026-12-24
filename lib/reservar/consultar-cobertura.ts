import { postPublicoWidget } from './api-publica';
import type { CoberturaReserva } from '@/lib/student/cobertura-reserva';

/** La consulta de la web de reservas y del widget incrustado (`baseUrl` vacío = mismo origen). Solo lee. */
export async function consultarCoberturaPublica(baseUrl: string, studioId: string, sesionId: string): Promise<CoberturaReserva | null> {
  const r = await postPublicoWidget(`${baseUrl}/api/public/cobertura-reserva`, { studioId, sesionId }, { studioId });
  const c = r.ok ? r.datos as CoberturaReserva | null : null;
  return c && typeof c.puede === 'boolean' ? c : null;
}
