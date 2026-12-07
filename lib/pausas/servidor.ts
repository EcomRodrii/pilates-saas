import type { SupabaseClient } from '@supabase/supabase-js';
import { ejecutarCancelacionReserva } from '@/lib/db/supabase-data-admin';
import { esReservaPlazaFija } from '@/lib/reservas/plaza-fija-id';
import { hoyEnEstudio } from '@/lib/utils';
import { enPausaElDia, type PausaMembresia } from './reglas.ts';

export const COLUMNAS_PAUSA = 'id, desde, vuelve_el, cuota_mensual, cobro_automatico, cobrar_desde, estado, finalizada_el, creada_en';

export function mapPausa(r: Record<string, unknown>): PausaMembresia {
  return {
    id: r.id as string,
    desde: r.desde as string,
    vuelveEl: (r.vuelve_el as string | null) ?? null,
    cuotaMensual: r.cuota_mensual == null ? null : Number(r.cuota_mensual),
    cobroAutomatico: r.cobro_automatico === true,
    cobrarDesde: (r.cobrar_desde as string | null) ?? null,
    estado: r.estado as PausaMembresia['estado'],
    finalizadaEl: (r.finalizada_el as string | null) ?? null,
    creadaEn: r.creada_en as string,
  };
}

/**
 * Cancela lo que tenía reservado DENTRO de la pausa: sin penalización y devolviendo la sesión del bono, porque lo
 * decide el estudio. Una a una: cada una puede dar la plaza a la siguiente de la lista de espera.
 */
export async function cancelarReservasDeLaPausa(
  admin: SupabaseClient, p: { studioId: string; socioId: string; desde: string; vuelveEl: string | null },
): Promise<{ canceladas: number; sinCancelar: number }> {
  const { data, error } = await admin.from('reservas')
    .select('id, sesiones!inner(inicio)')
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId)
    .in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'])
    .gt('sesiones.inicio', new Date().toISOString());
  if (error) throw new Error(error.message);
  const dentro = ((data ?? []) as unknown as { id: string; sesiones: { inicio: string } }[])
    .filter(r => enPausaElDia(p, hoyEnEstudio(new Date(r.sesiones.inicio))));

  let canceladas = 0;
  let sinCancelar = 0;
  for (const r of dentro) {
    const res = await ejecutarCancelacionReserva(admin, {
      studioId: p.studioId, reservaId: r.id, socioId: null, omitirPenalizacion: true,
      otorgarRecuperacionPlazaFija: false, devolverSiempre: true,
      // Una clase fija así etiquetada se vuelve a reservar sola si la pausa se acorta.
      motivoCancelacion: esReservaPlazaFija(r.id) ? 'plaza_fija_retirada' : undefined,
    });
    if ('error' in res) { sinCancelar++; continue; }
    canceladas++;
    // No es una cancelación tardía de la alumna.
    await admin.from('reservas').update({ cancelada_tardia: false }).eq('id', r.id).eq('studio_id', p.studioId).eq('estado', 'CANCELADA');
  }
  return { canceladas, sinCancelar };
}
