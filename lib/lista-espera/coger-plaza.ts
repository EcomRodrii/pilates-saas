// I-043. Quien espera con una clase suelta sin usar no sube solo (`reevaluarEsperaDeSocia`: se la gastaría sin pedirlo).
// Aquí la pide ella. No decide nada: `promocionar_espera_de_sesion` sigue mandando en aforo, derecho y ORDEN, así que si
// alguien va delante y puede, sube esa persona.
import type { SupabaseClient } from '@supabase/supabase-js';
import { soloConSubidaDirecta, type PromoverSesion } from './reevaluar-socia.ts';

export type ResultadoCogerPlaza = { ok: true } | { ok: false; error: string };

const SIGUE = 'Ahora mismo no puedes coger esta plaza. Sigues en la lista de espera.';

export async function cogerPlazaDesdeEspera(
  admin: SupabaseClient, p: { studioId: string; socioId: string; reservaId: string }, promover?: PromoverSesion,
): Promise<ResultadoCogerPlaza> {
  const leer = async () => {
    const { data, error } = await admin.from('reservas').select('estado, sesion_id, oferta_expira_en, sesiones!inner(inicio, cancelada)')
      .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).maybeSingle();
    if (error) throw new Error(error.message);
    return data as { estado: string; sesion_id: string; oferta_expira_en: string | null; sesiones: unknown } | null;
  };
  const fila = await leer();
  if (!fila) return { ok: false, error: 'No encontramos tu apunte en la lista.' };
  if (fila.estado === 'CONFIRMADA') return { ok: true };
  const sesion = [fila.sesiones].flat()[0] as { inicio: string; cancelada?: boolean | null } | undefined;
  if (fila.estado !== 'LISTA_ESPERA' || !sesion || sesion.cancelada || new Date(sesion.inicio).getTime() <= Date.now()) {
    return { ok: false, error: 'Esta plaza ya no se puede coger.' };
  }
  // Con plazo para aceptar manda la oferta: aquí no se salta.
  if ((await soloConSubidaDirecta(admin, p.studioId, [fila.sesion_id])).length === 0) return { ok: false, error: SIGUE };
  const subir = promover ?? (await import('@/lib/db/supabase-data-admin')).promocionarEsperaDeSesion;
  await subir(admin, { studioId: p.studioId, sesionId: fila.sesion_id });
  return (await leer())?.estado === 'CONFIRMADA' ? { ok: true } : { ok: false, error: SIGUE };
}
