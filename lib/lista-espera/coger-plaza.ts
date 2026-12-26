// I-043. Quien espera con una clase suelta sin usar no sube solo (`reevaluarEsperaDeSocia`: se la gastaría sin pedirlo).
// Aquí la pide ella. No decide nada: `promocionar_espera_de_sesion` sigue mandando en aforo, derecho y ORDEN, así que si
// alguien va delante y puede, sube esa persona.
import type { SupabaseClient } from '@supabase/supabase-js';
import { soloConSubidaDirecta, tieneSueltaSinUsar, type PromoverSesion } from './reevaluar-socia.ts';

export type ResultadoCogerPlaza = { ok: true } | { ok: false; error: string };

const SIGUE = 'Ahora mismo no puedes coger esta plaza. Sigues en la lista de espera.';

type Fila = { estado: string; sesion_id: string; creado_en: string; oferta_expira_en: string | null; sesiones: unknown };
type P = { studioId: string; socioId: string; reservaId: string };

async function leer(admin: SupabaseClient, p: P): Promise<Fila | null> {
  const { data, error } = await admin.from('reservas')
    .select('estado, sesion_id, creado_en, oferta_expira_en, sesiones!inner(inicio, cancelada, aforo_maximo)')
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Fila | null;
}

/** La sesión en la que puede coger plaza ahora, o `null`. Es lo que decide si la app enseña el botón. */
export async function sesionDondeCogerPlaza(admin: SupabaseClient, p: P): Promise<string | null> {
  const fila = await leer(admin, p);
  if (!fila || fila.estado !== 'LISTA_ESPERA' || fila.oferta_expira_en) return null;
  const sesion = [fila.sesiones].flat()[0] as { inicio: string; cancelada?: boolean | null; aforo_maximo: number } | undefined;
  if (!sesion || sesion.cancelada || new Date(sesion.inicio).getTime() <= Date.now()) return null;
  // Con plazo para aceptar manda la oferta: aquí no se salta. Y solo para quien no sube sola por tener una suelta.
  if ((await soloConSubidaDirecta(admin, p.studioId, [fila.sesion_id])).length === 0) return null;
  if (!await tieneSueltaSinUsar(admin, p)) return null;

  const { data, error } = await admin.from('reservas').select('id, socio_id, estado, creado_en, oferta_expira_en')
    .eq('studio_id', p.studioId).eq('sesion_id', fila.sesion_id).in('estado', ['CONFIRMADA', 'ASISTIDA', 'LISTA_ESPERA']);
  if (error) throw new Error(error.message);
  const otras = (data ?? []) as { id: string; socio_id: string; estado: string; creado_en: string; oferta_expira_en: string | null }[];
  if (otras.filter((r) => r.estado !== 'LISTA_ESPERA').length >= sesion.aforo_maximo) return null;
  const cola = otras.filter((r) => r.estado === 'LISTA_ESPERA' && r.id !== p.reservaId);
  if (cola.some((r) => r.oferta_expira_en)) return null;
  if (cola.length === 0) return fila.sesion_id;

  // Nadie sube sin pedirlo: si por delante (antigüedad, o prioridad por haber pagado) hay alguien con una suelta sin
  // usar, subir la cola se la gastaría.
  const pagos = await admin.from('pagos_clase').select('reserva_id')
    .eq('studio_id', p.studioId).eq('estado', 'COMPENSADA').not('prioridad_espera_desde', 'is', null)
    .in('reserva_id', cola.map((r) => r.id));
  if (pagos.error) throw new Error(pagos.error.message);
  const conPrioridad = new Set((pagos.data ?? []).map((x) => (x as { reserva_id: string }).reserva_id));
  for (const r of cola.filter((x) => x.creado_en <= fila.creado_en || conPrioridad.has(x.id))) {
    if (await tieneSueltaSinUsar(admin, { studioId: p.studioId, socioId: r.socio_id })) return null;
  }
  return fila.sesion_id;
}

export async function cogerPlazaDesdeEspera(
  admin: SupabaseClient, p: P, promover?: PromoverSesion,
): Promise<ResultadoCogerPlaza> {
  if ((await leer(admin, p))?.estado === 'CONFIRMADA') return { ok: true };
  const sesionId = await sesionDondeCogerPlaza(admin, p);
  if (!sesionId) return { ok: false, error: SIGUE };
  const subir = promover ?? (await import('@/lib/db/supabase-data-admin')).promocionarEsperaDeSesion;
  await subir(admin, { studioId: p.studioId, sesionId });
  return (await leer(admin, p))?.estado === 'CONFIRMADA' ? { ok: true } : { ok: false, error: SIGUE };
}
