// I-032. Dos pestañas confirman la misma clase gastando la última del bono: la segunda llega al control de plan SIN saldo
// y decía «necesitas un plan o bono» (y ofrecía comprar otro) con la clase ya reservada. Antes de rechazar por plan se
// mira si ya está apuntada. Lo usan la vista previa (app, web y widget) y la reserva.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface YaApuntada { error: string; codigo: 'ya-reservada' }

/** `null`: no está apuntada (o no se ha podido leer): sigue el rechazo de siempre. Los estados, los de `evaluar_reserva`. */
export async function yaApuntada(
  admin: SupabaseClient, p: { studioId: string; sesionId: string; socioId: string },
): Promise<YaApuntada | null> {
  const { data, error } = await admin.from('reservas').select('estado')
    .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).eq('socio_id', p.socioId)
    .in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'ASISTIDA', 'PENDIENTE_APROBACION']).limit(1);
  const fila = error ? undefined : (data as { estado: string }[] | null)?.[0];
  if (!fila) return null;
  return {
    codigo: 'ya-reservada',
    error: fila.estado === 'LISTA_ESPERA' ? 'Ya estás en la lista de espera de esta clase' : 'Ya tienes una reserva en esta clase',
  };
}
