import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlmacenSalidas, ReservaSalida } from './salidas.ts';

const RESERVAS: readonly string[] = ['RESERVADO', 'YA_ENVIADO', 'EN_CURSO', 'INCIERTO', 'DEFINITIVO', 'AGOTADO'];

/** `destinoHash`: sha256 del destino (ver `hashDestino`), para poder conciliar un envío INCIERTO si Meta avisa de que salió. */
export function almacenSalidasSupabase(admin: SupabaseClient, studioId: string, destinoHash: string | null = null): AlmacenSalidas {
  return {
    async reservar(clave, token) {
      const { data, error } = await admin.rpc('reservar_salida_whatsapp', {
        p_studio_id: studioId, p_clave: clave, p_token: token, p_max_intentos: 3, p_caduca_minutos: 5, p_destino_hash: destinoHash,
      });
      if (error) throw new Error(`reservar_salida_whatsapp: ${error.message}`);
      if (typeof data !== 'string' || !RESERVAS.includes(data)) throw new Error('reservar_salida_whatsapp: respuesta inesperada');
      return data as ReservaSalida;
    },
    async registrar(clave, token, r) {
      const { data, error } = await admin.rpc('registrar_resultado_salida_whatsapp', {
        p_studio_id: studioId, p_clave: clave, p_token: token, p_estado: r.estado,
        p_clase_fallo: r.estado === 'ENVIADO' ? null : r.clase, p_provider_id: r.estado === 'ENVIADO' ? (r.providerId ?? null) : null,
      });
      if (error) throw new Error(`registrar_resultado_salida_whatsapp: ${error.message}`);
      return data === true;
    },
  };
}
