// I-043. Quien espera con una clase suelta sin usar no sube solo (`reevaluarEsperaDeSocia`: se la gastaría sin pedirlo).
// Aquí la pide. Todo lo decide `coger_plaza_desde_espera` en la base: si no saliera SU reserva, no sube nadie.
import type { SupabaseClient } from '@supabase/supabase-js';
import { conReintentoPorInterbloqueo } from '../reservas/consumo-bono-reserva.ts';
import { tieneSueltaSinUsar } from './reevaluar-socia.ts';

type P = { studioId: string; socioId: string; reservaId: string };
export type ResultadoCogerPlaza = { ok: true } | { ok: false; error: string };

const SIGUE = 'Ahora mismo no puedes coger esta plaza. Sigues en la lista de espera.';

async function pedir(admin: SupabaseClient, p: P, simular: boolean): Promise<{ puede: boolean; paga: string | null }> {
  const { data, error } = await conReintentoPorInterbloqueo(() => admin.rpc('coger_plaza_desde_espera', {
    p_studio_id: p.studioId, p_reserva_id: p.reservaId, p_socio_id: p.socioId, p_simular: simular,
  }));
  if (error) throw new Error(`coger_plaza_desde_espera: ${error.message}`);
  const fila = (Array.isArray(data) ? data[0] : data) as { puede?: boolean; paga?: string | null } | null | undefined;
  return { puede: fila?.puede === true, paga: fila?.paga ?? null };
}

/** Para enseñar o no el botón, sin tocar nada. `paga`: el bono que se gastaría, si gasta alguno. */
export async function puedeCogerPlazaAhora(admin: SupabaseClient, p: P): Promise<{ puede: boolean; paga: string | null }> {
  // Solo para quien no sube solo.
  if (!await tieneSueltaSinUsar(admin, p)) return { puede: false, paga: null };
  return pedir(admin, p, true);
}

export async function cogerPlazaDesdeEspera(
  admin: SupabaseClient, p: P, avisar?: (sesionId: string) => Promise<void>,
): Promise<ResultadoCogerPlaza> {
  // Segunda pestaña o respuesta perdida: ya es suya.
  const { data: ya } = await admin.from('reservas').select('estado')
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).maybeSingle();
  if ((ya as { estado?: string } | null)?.estado === 'CONFIRMADA') return { ok: true };
  if (!await tieneSueltaSinUsar(admin, p) || !(await pedir(admin, p, false)).puede) return { ok: false, error: SIGUE };
  // La plaza ya está confirmada: un fallo al avisar no la deshace.
  try {
    const { data } = await admin.from('reservas').select('sesion_id')
      .eq('id', p.reservaId).eq('studio_id', p.studioId).maybeSingle();
    const sesionId = (data as { sesion_id?: string } | null)?.sesion_id;
    if (sesionId) await (avisar ?? (async (s: string) => {
      const { seguirPromocionDeEspera } = await import('@/lib/db/supabase-data-admin');
      await seguirPromocionDeEspera(admin, {
        studioId: p.studioId, sesionId: s, promovidaSocioId: p.socioId, ofertaSocioId: null, ofertaExpiraEn: null,
      });
    }))(sesionId);
  } catch (e) {
    console.error('[cogerPlazaDesdeEspera] aviso:', e instanceof Error ? e.message : e);
  }
  return { ok: true };
}
