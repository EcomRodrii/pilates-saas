// I-032. Dos pestañas confirman la misma clase gastando la última del bono: la segunda llega al control de plan SIN saldo
// y decía «necesitas un plan o bono» (y ofrecía comprar otro) con la clase ya reservada. Antes de rechazar por plan se
// mira si ya está apuntada.
import type { SupabaseClient } from '@supabase/supabase-js';

export const YA_RESERVADA = { error: 'Ya tienes una reserva en esta clase', codigo: 'ya-reservada' } as const;

export async function rechazoSiNoEstabaYa<T>(
  admin: SupabaseClient, p: { studioId: string; sesionId: string; socioId: string }, rechazo: T,
): Promise<T | typeof YA_RESERVADA> {
  const { data, error } = await admin.from('reservas').select('id')
    .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).eq('socio_id', p.socioId)
    .in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']).limit(1);
  // Sin poder leerlo, el rechazo de siempre.
  return !error && data?.length ? YA_RESERVADA : rechazo;
}
