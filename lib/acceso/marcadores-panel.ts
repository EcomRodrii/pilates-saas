import { checkinPublico } from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { abrirPuertaDelEstudio, tieneKisi } from '@/lib/kisi-servidor';
import type { Marcadores } from '@/lib/acceso/escanear-servidor';

// Cómo actúa el PANEL tras un 🟢: marca con `checkinPublico` (el check-in de
// siempre: ASISTIDA + créditos + referido + racha, idempotente). La puerta de
// Kisi, si el estudio la tiene, NO se abre sola: se ofrece un botón y la abre
// quien está mirando (decisión del fundador, 28-sep).
export function marcadoresDelPanel(studioId: string): Marcadores {
  return {
    async marcar(reservaId, respetaCorreccion) {
      const r = await checkinPublico({ studioId, reservaId, respetaCorreccion });
      if (!('error' in r)) return { ok: true, yaEstaba: 'yaEstaba' in r };
      // Dos lecturas a la vez (Llegadas y la lista, dos recepcionistas): la otra la marcó entre nuestra
      // lectura y nuestro check-in. Está registrada; no es un fallo. Lo mismo que hace la lista.
      const admin = getSupabaseAdmin();
      if (admin) {
        const { data } = await admin.from('reservas').select('estado').eq('id', reservaId).eq('studio_id', studioId).maybeSingle();
        if (data?.estado === 'ASISTIDA') return { ok: true, yaEstaba: true };
      }
      return { ok: false, error: r.error ?? 'No se ha podido registrar la asistencia.' };
    },
    tienePuerta() {
      return tieneKisi(studioId);
    },
    async abrirPuerta() {
      const p = await abrirPuertaDelEstudio(studioId);
      if (!p.ok) console.error('[acceso] kisi', p.error);
      return p.ok ? 'abierta' : 'fallo';
    },
  };
}
