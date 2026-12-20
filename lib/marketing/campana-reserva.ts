import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClaseFallo } from './clasificar-fallo.ts';
import type { EnvioCampana } from './campana-envios.ts';

// Reserva atómica del envío de una campaña (migración 20261220192943): la fila de `campana_envios` ES la reserva.
// Estas funciones son el único punto que habla con las RPC; la lógica de decisión vive en Postgres (una sola fuente
// de verdad, con la concurrencia resuelta por el motor) y se prueba en supabase/tests/campana-envios-reserva.test.ts.

export type ResultadoReserva = 'RESERVADO' | 'YA_ENVIADO' | 'EN_CURSO' | 'INCIERTO' | 'DEFINITIVO' | 'AGOTADO';
const RESERVAS: readonly string[] = ['RESERVADO', 'YA_ENVIADO', 'EN_CURSO', 'INCIERTO', 'DEFINITIVO', 'AGOTADO'];

/** Máximo de intentos por destinataria (incluye el primero). Solo los fallos RECUPERABLES consumen más de uno. */
export const MAX_INTENTOS_ENVIO = 3;
/** Minutos sin resultado tras los que una reserva se da por abandonada (pasa a INCIERTO, nunca se reenvía sola). */
export const MINUTOS_RESERVA = 10;

export async function reservarEnvioCampana(
  admin: SupabaseClient,
  p: { campanaId: string; studioId: string; socioId: string; canal: 'EMAIL' | 'WHATSAPP'; token: string },
): Promise<ResultadoReserva> {
  const { data, error } = await admin.rpc('reservar_envio_campana', {
    p_campana_id: p.campanaId, p_studio_id: p.studioId, p_socio_id: p.socioId, p_canal: p.canal, p_token: p.token,
    p_max_intentos: MAX_INTENTOS_ENVIO, p_caduca_minutos: MINUTOS_RESERVA,
  });
  // Un error al reservar NO se traga: sin reserva no hay envío (lanzar deja que Inngest reintente el paso).
  if (error) throw new Error(`reservar_envio_campana: ${error.message}`);
  if (typeof data !== 'string' || !RESERVAS.includes(data)) throw new Error('reservar_envio_campana: respuesta inesperada');
  return data as ResultadoReserva;
}

export interface ResultadoEnvioReservado {
  estado: 'ENVIADO' | 'FALLIDO' | 'INCIERTO';
  clase?: ClaseFallo;
  providerId?: string | null;
  /** Sin nombres, correos ni teléfonos: es dato personal y `anonimizar_socio` lo vacía. */
  detalle?: string | null;
}

/** NUNCA lanza: el proveedor ya contestó y un fallo al anotar no debe provocar un reintento que reenvíe. */
export async function registrarResultadoEnvio(
  admin: SupabaseClient,
  p: { campanaId: string; socioId: string; token: string } & ResultadoEnvioReservado,
): Promise<{ ok: true; aplicado: boolean } | { ok: false; error: string }> {
  try {
    const { data, error } = await admin.rpc('registrar_resultado_envio_campana', {
      p_campana_id: p.campanaId, p_socio_id: p.socioId, p_token: p.token, p_estado: p.estado,
      p_clase_fallo: p.clase ?? null, p_provider_id: p.providerId ?? null, p_detalle: p.detalle ?? null,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, aplicado: data === true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Omitidas (no se intentó): nunca pisan una fila con rastro de intento. No lanza. */
export async function anotarOmitidasCampana(
  admin: SupabaseClient,
  filas: readonly EnvioCampana[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!filas.length) return { ok: true };
  try {
    const TAM = 500;
    for (let i = 0; i < filas.length; i += TAM) {
      const lote = filas.slice(i, i + TAM).map(f => ({
        campana_id: f.campanaId, studio_id: f.studioId, socio_id: f.socioId, canal: f.canal, detalle: f.detalle ?? null,
      }));
      const { error } = await admin.rpc('anotar_omitidas_campana', { p_filas: lote });
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Reservas abandonadas → INCIERTO. Devuelve cuántas. No lanza. */
export async function recuperarEnviosBloqueados(admin: SupabaseClient, campanaId?: string): Promise<number> {
  try {
    const { data, error } = await admin.rpc('recuperar_envios_campana_bloqueados', {
      p_campana_id: campanaId ?? null, p_minutos: MINUTOS_RESERVA,
    });
    return error || typeof data !== 'number' ? 0 : data;
  } catch {
    return 0;
  }
}

/** Nueva ejecución de envío: los fallos RECUPERABLES (rechazo explícito del proveedor) recuperan sus intentos. No lanza. */
export async function reiniciarIntentosCampana(admin: SupabaseClient, campanaId: string): Promise<number> {
  try {
    const { data, error } = await admin.rpc('reiniciar_intentos_campana', { p_campana_id: campanaId });
    return error || typeof data !== 'number' ? 0 : data;
  } catch {
    return 0;
  }
}
