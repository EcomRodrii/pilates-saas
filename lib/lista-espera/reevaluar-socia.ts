// Tras un cobro, una venta, una asignación o una reactivación: volver a recorrer las colas donde esta persona espera.
// `promocionar_siguiente_espera` salta a quien no tiene derecho ese día y, sin esto, nada volvía a mirar la cola.
// No decide nada: la base sigue mandando en aforo, derecho y ORDEN (puede subir alguien que iba delante).
// Dos casos en los que NO se repasa:
//  · tiene una clase suelta sin usar: la compró para una clase concreta y una subida aquí se la gastaría en otra;
//  · la clase ofrece la plaza con plazo (no la confirma): dos repasos a la vez podrían ofrecerla a dos personas.
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '../utils.ts';

export type PromoverSesion = (admin: SupabaseClient, p: { studioId: string; sesionId: string }) => Promise<boolean>;

/** Tope de clases por pasada: nadie espera en tantas. */
const MAX_SESIONES = 20;
/** Plazas seguidas de una misma clase, si quien sube va delante de esta persona. */
const MAX_POR_SESION = 3;

export async function reevaluarEsperaDeSocia(
  admin: SupabaseClient,
  p: { studioId: string; socioId: string },
  promover?: PromoverSesion,
): Promise<{ promovidas: number; fallos: number }> {
  const res = { promovidas: 0, fallos: 0 };
  const ahora = new Date().toISOString();
  const esperando = async (): Promise<string[]> => {
    const { data, error } = await admin.from('reservas')
      .select('sesion_id, sesiones!inner(inicio)')
      .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'LISTA_ESPERA')
      .is('oferta_expira_en', null).gt('sesiones.inicio', ahora).limit(MAX_SESIONES);
    if (error) throw new Error(error.message);
    return (data ?? []).map(r => (r as { sesion_id: string }).sesion_id);
  };
  // Una oferta viva no ocupa aforo: promover otra vez ofrecería la misma plaza a dos personas.
  const conOfertaViva = async (ids: string[]): Promise<Set<string>> => {
    const { data, error } = await admin.from('reservas').select('sesion_id')
      .eq('studio_id', p.studioId).eq('estado', 'LISTA_ESPERA').in('sesion_id', ids).not('oferta_expira_en', 'is', null);
    if (error) throw new Error(error.message);
    return new Set((data ?? []).map(r => (r as { sesion_id: string }).sesion_id));
  };

  const enCola = await esperando();
  if (enCola.length === 0 || await tieneSueltaSinUsar(admin, p)) return res;
  const ids = await soloConSubidaDirecta(admin, p.studioId, enCola);
  if (ids.length === 0) return res;
  const subir = promover ?? (await import('@/lib/db/supabase-data-admin')).promocionarEsperaDeSesion;
  for (const sesionId of ids) {
    try {
      for (let i = 0; i < MAX_POR_SESION; i++) {
        if ((await conOfertaViva([sesionId])).size > 0) break;
        if (!(await subir(admin, { studioId: p.studioId, sesionId }))) break;
        res.promovidas += 1;
        if (!(await esperando()).includes(sesionId)) break;
      }
    } catch {
      res.fallos += 1;
    }
  }
  return res;
}

type Admin = SupabaseClient;

export async function tieneSueltaSinUsar(admin: Admin, p: { studioId: string; socioId: string }): Promise<boolean> {
  const { data, error } = await admin.from('suscripciones')
    .select('sesiones_restantes, fecha_fin, planes_tarifa!inner(tipo, sesiones)')
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'ACTIVA').gt('sesiones_restantes', 0);
  if (error) throw new Error(error.message);
  const hoy = hoyEnEstudio();
  return (data ?? []).some(s => {
    const caducada = (s as { fecha_fin?: string | null }).fecha_fin;
    if (caducada && caducada < hoy) return false;
    const plan = [(s as { planes_tarifa?: unknown }).planes_tarifa].flat()[0] as { tipo?: string; sesiones?: number | null } | undefined;
    return plan?.tipo === 'PUNTUAL' || plan?.sesiones === 1;
  });
}

/** Las clases donde la plaza se confirma sola: el plazo del tipo de clase manda sobre el del estudio. */
export async function soloConSubidaDirecta(admin: Admin, studioId: string, ids: string[]): Promise<string[]> {
  const [estudio, sesiones] = await Promise.all([
    admin.from('studios').select('lista_espera_plazo_aceptacion_minutos').eq('id', studioId).maybeSingle(),
    admin.from('sesiones').select('id, tipos_clase(lista_espera_plazo_aceptacion_minutos)').eq('studio_id', studioId).in('id', ids),
  ]);
  if (estudio.error) throw new Error(estudio.error.message);
  if (sesiones.error) throw new Error(sesiones.error.message);
  const delEstudio = (estudio.data as { lista_espera_plazo_aceptacion_minutos?: number | null } | null)?.lista_espera_plazo_aceptacion_minutos;
  return (sesiones.data ?? []).filter(s => {
    const tipo = [(s as { tipos_clase?: unknown }).tipos_clase].flat()[0] as { lista_espera_plazo_aceptacion_minutos?: number | null } | null | undefined;
    return (tipo?.lista_espera_plazo_aceptacion_minutos ?? delEstudio ?? 0) <= 0;
  }).map(s => (s as { id: string }).id);
}
