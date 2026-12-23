// El cobro, la venta o el alta YA están hechos: repasar la espera nunca los puede convertir en error.
import type { SupabaseClient } from '@supabase/supabase-js';
import { reevaluarEsperaDeSocia } from './reevaluar-socia.ts';

export async function reevaluarSinRomper(admin: SupabaseClient, studioId: string, socioId: string | null | undefined): Promise<void> {
  if (!socioId) return;
  try {
    const r = await reevaluarEsperaDeSocia(admin, { studioId, socioId });
    if (r.fallos > 0) console.error('[lista-espera] colas sin repasar tras un pago o alta', r.fallos);
  } catch (e) {
    console.error('[lista-espera] no se pudieron repasar las colas tras un pago o alta', e instanceof Error ? e.message : e);
  }
}

export async function reevaluarPorRecibo(admin: SupabaseClient, studioId: string, reciboId: string): Promise<void> {
  try {
    const { data } = await admin.from('recibos').select('socio_id').eq('id', reciboId).eq('studio_id', studioId).maybeSingle();
    await reevaluarSinRomper(admin, studioId, (data as { socio_id?: string | null } | null)?.socio_id);
  } catch (e) {
    console.error('[lista-espera] no se pudo leer el recibo para repasar las colas', e instanceof Error ? e.message : e);
  }
}
