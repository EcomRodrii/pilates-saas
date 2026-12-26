// Lista de espera de una MENSUALIDAD (migr 20261218130000). La base decide quién, cuándo y si cabe; esto solo envuelve
// las RPC y manda el aviso por el motor de notificaciones de siempre (envío simulado de serie: ver `CUOTA_ESPERA_PLAZA`).
import type { SupabaseClient } from '@supabase/supabase-js';
import { EVENTOS } from '../notifications/eventos.ts';

export interface DisponibilidadTarifa {
  existe: boolean; cerradaAMano: boolean; completa: boolean; motivo: string;
  cupo: { maximo: number | null; ocupadas: number | null; reservadas: number | null; quedan: number | null };
  capacidad: { controlada: boolean; cabe: boolean; verificable: boolean; bloqueo: string | null };
}

export async function disponibilidadDeTarifa(admin: SupabaseClient, studioId: string, planId: string): Promise<DisponibilidadTarifa> {
  const { data, error } = await admin.rpc('tarifa_disponibilidad', { p_studio_id: studioId, p_plan_id: planId });
  if (error) throw error;
  const f = (data as Record<string, unknown>[] | null)?.[0];
  if (!f) throw new Error('tarifa_disponibilidad sin fila');
  return {
    existe: f.existe === true, cerradaAMano: f.cerrada_a_mano === true, completa: f.completa === true, motivo: (f.motivo as string | null) ?? '',
    cupo: { maximo: f.cupo_maximo as number | null, ocupadas: f.cupo_ocupadas as number | null, reservadas: f.cupo_reservadas as number | null, quedan: f.cupo_quedan as number | null },
    capacidad: { controlada: f.capacidad_controlada === true, cabe: f.capacidad_cabe !== false, verificable: f.capacidad_verificable !== false, bloqueo: (f.capacidad_bloqueo as string | null) ?? null },
  };
}

/**
 * Para ENSEÑAR una cuota como agotada antes de cobrar (quien decide sigue siendo el cobro). Solo cuando no hay nada que
 * el cobro pueda recuperar: con plazas apartadas por intentos a medias, el cobro las libera antes de decir que no, y
 * quitar el botón aquí las dejaría ocupadas sin comprador que las recupere.
 */
export async function cuotaSinPlaza(admin: SupabaseClient, studioId: string, planId: string): Promise<boolean> {
  const d = await disponibilidadDeTarifa(admin, studioId, planId);
  if (d.cupo.maximo !== null && (d.cupo.ocupadas ?? 0) >= d.cupo.maximo) return true;
  if (!d.capacidad.controlada || d.capacidad.cabe) return false;
  // La capacidad la comparten varias tarifas: vale cualquier plaza apartada del estudio.
  const { data, error } = await admin.from('tarifa_altas_plazas').select('id').eq('studio_id', studioId).eq('estado', 'RESERVADA').limit(1);
  if (error) throw error;
  return (data ?? []).length === 0;
}

/**
 * I-048 en los catálogos (tienda, widgets, /reservar): marca las cuotas sin plaza. Solo preguntan las que tienen límite.
 * Fuera de la caché del catálogo: la plaza cambia con cada compra. Si no se puede mirar, se ofrece y decide el cobro.
 */
export async function marcarCuotasSinPlaza<T extends { id: string; tipo: string }>(
  admin: SupabaseClient, studioId: string, planes: T[], env: Record<string, string | undefined> = process.env,
): Promise<(T & { agotada?: boolean; conEspera?: boolean })[]> {
  const cuotas = planes.filter(p => p.tipo === 'MENSUAL').map(p => p.id);
  if (!cuotas.length) return planes;
  const agotadas = new Set<string>();
  try {
    const { data, error } = await admin.from('planes_tarifa').select('id').eq('studio_id', studioId).in('id', cuotas)
      .or('max_altas_activas.not.is.null,controla_capacidad.eq.true');
    if (error) throw error;
    await Promise.all((data ?? []).map(async (p) => {
      if (await cuotaSinPlaza(admin, studioId, p.id as string)) agotadas.add(p.id as string);
    }));
  } catch (e) {
    console.error('[cuotas] no se pudo mirar la plaza de las cuotas del catálogo', studioId, e instanceof Error ? e.message : e);
  }
  if (!agotadas.size) return planes;
  const espera = avisosDeEsperaActivos(env);
  return planes.map(p => (agotadas.has(p.id) ? { ...p, agotada: true, ...(espera ? { conEspera: true } : {}) } : p));
}

export type MotivoApuntar = 'TARIFA_NO_ENCONTRADA' | 'TARIFA_CERRADA' | 'YA_TIENE_LA_TARIFA' | 'TARIFA_CON_PLAZAS' | 'SOCIA_NO_ENCONTRADA';
export const MENSAJE_APUNTAR: Record<MotivoApuntar, string> = {
  TARIFA_NO_ENCONTRADA: 'Esa tarifa no existe.',
  TARIFA_CERRADA: 'Esta tarifa está cerrada: no admite lista de espera.',
  YA_TIENE_LA_TARIFA: 'Ya tiene esta tarifa.',
  TARIFA_CON_PLAZAS: 'Todavía hay plazas: puede comprarla ahora.',
  SOCIA_NO_ENCONTRADA: 'Ese cliente no existe en este estudio.',
};

/** Los mismos motivos, dichos a la propia alumna. */
export const MENSAJE_APUNTAR_ALUMNA: Record<MotivoApuntar, string> = {
  TARIFA_NO_ENCONTRADA: 'Esa cuota ya no está disponible.',
  TARIFA_CERRADA: 'Esta cuota está cerrada y no admite lista de espera.',
  YA_TIENE_LA_TARIFA: 'Ya tienes esta cuota.',
  TARIFA_CON_PLAZAS: 'Ahora mismo hay plaza: puedes contratarla ya.',
  SOCIA_NO_ENCONTRADA: 'No te encontramos en este estudio.',
};

export function motivoDeApuntar(e: unknown): MotivoApuntar | null {
  const msg = (e as { message?: unknown } | null)?.message;
  if (typeof msg !== 'string') return null;
  return (Object.keys(MENSAJE_APUNTAR) as MotivoApuntar[]).find(k => msg.includes(k)) ?? null;
}

export async function apuntarseEnEspera(admin: SupabaseClient, p: { studioId: string; planId: string; socioId: string; sinCobroAutomatico?: boolean }) {
  const { data, error } = await admin.rpc('tarifa_espera_apuntar', {
    p_studio_id: p.studioId, p_plan_id: p.planId, p_socio_id: p.socioId, p_sin_cobro_automatico: p.sinCobroAutomatico === true,
  });
  if (error) throw error;
  const f = (data as { id: string; estado: string; posicion: number; nueva: boolean }[])[0];
  return { id: f.id, estado: f.estado, posicion: f.posicion, nueva: f.nueva };
}

/** Interruptor de avisos reales de la lista de espera de mensualidades: apagado salvo `CUOTA_ESPERA_AVISOS_REALES=1`. */
export function avisosDeEsperaActivos(env: Record<string, string | undefined> = process.env): boolean {
  return env.CUOTA_ESPERA_AVISOS_REALES === '1';
}

/**
 * Un barrido: caduca ofertas, ofrece lo que hay libre y manda el aviso de cada oferta que aún no lo tiene. El aviso se
 * RECLAMA con compare-and-set antes de enviarlo y se marca después: dos procesos a la vez o un reintento no duplican.
 * Si el envío falla, el reclamo caduca a los 5 minutos y otro barrido lo reintenta (la clave de dedup del motor de
 * notificaciones cubre el caso de que el primer envío sí llegara).
 */
export async function barrerEsperaDeCuotas(
  admin: SupabaseClient,
  publicar: (e: { type: string; studioId: string; data: Record<string, unknown>; resource: { type: string; id: string }; dedupKey: string }) => Promise<unknown>,
  ahora = new Date(),
  opciones: { avisosReales?: boolean; /** Solo este estudio (pruebas en paralelo sobre una base compartida). Sin él, todos: es lo que hace el cron. */ studioId?: string } = {},
): Promise<{ ofertas: number; avisos: number; omitidos: number; pausados: number; fallos: number }> {
  const avisosReales = opciones.avisosReales ?? avisosDeEsperaActivos();
  let consulta = admin.from('tarifa_espera').select('studio_id, plan_id').in('estado', ['ESPERANDO', 'OFRECIDA']);
  if (opciones.studioId) consulta = consulta.eq('studio_id', opciones.studioId);
  const { data: vivas, error } = await consulta.limit(500);
  if (error) throw error;
  const planes = new Map<string, { studioId: string; planId: string }>();
  for (const f of vivas ?? []) planes.set(`${f.studio_id}:${f.plan_id}`, { studioId: f.studio_id as string, planId: f.plan_id as string });
  let ofertas = 0; let avisos = 0; let omitidos = 0; let pausados = 0; let fallos = 0;
  for (const { studioId, planId } of planes.values()) {
    // Interruptor de avisos reales APAGADO: el barrido no ofrece ni caduca nada (una oferta que nadie va a avisar solo
    // gastaría el turno). Las ofertas ya hechas por la baja se quedan como están; la base devuelve a la cola las que
    // caducan sin haberse avisado, así que al encenderlo nadie ha perdido su turno.
    if (!avisosReales) { pausados++; continue; }
    try {
      const { data: nuevas, error: e1 } = await admin.rpc('tarifa_espera_ofrecer', { p_studio_id: studioId, p_plan_id: planId });
      if (e1) throw e1;
      ofertas += (nuevas as unknown[] | null)?.length ?? 0;
      const { data: porAvisar, error: e2 } = await admin.from('tarifa_espera')
        .select('id, socio_id, oferta_n, oferta_expira_en').eq('studio_id', studioId).eq('plan_id', planId).eq('estado', 'OFRECIDA').is('avisada_en', null).gt('oferta_expira_en', ahora.toISOString());
      if (e2) throw e2;
      if (!porAvisar?.length) continue;
      const [{ data: plan }, { data: studio }] = await Promise.all([
        admin.from('planes_tarifa').select('nombre').eq('id', planId).maybeSingle(),
        admin.from('studios').select('slug').eq('id', studioId).maybeSingle(),
      ]);
      for (const o of porAvisar) {
        // Cada oferta por su cuenta: un fallo al notificar a una no deja sin avisar a las demás ni deshace nada ya hecho
        // (la baja y la oferta están confirmadas en la base). Si algo falla, `avisada_en` queda vacío y el reclamo caduca
        // a los 5 min: el siguiente barrido la reintenta, sin duplicar (dedupKey de la oferta).
        try {
          const { data: reclamada } = await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: o.id as string });
          if (reclamada !== true) continue;
          const expira = new Date(o.oferta_expira_en as string);
          const dedupKey = `cuota-espera:${o.id}:${o.oferta_n}`;
          const creadas = await publicar({
            type: EVENTOS.CUOTA_ESPERA_PLAZA, studioId,
            data: {
              cuota: (plan?.nombre as string | undefined) ?? 'tu cuota', slug: (studio?.slug as string | undefined) ?? '', socioId: o.socio_id,
              hora: expira.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }),
              dia: expira.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }),
            },
            resource: { type: 'tarifa_espera', id: o.id as string },
            dedupKey,
          });
          // `publish` no lanza. [] vale por tres cosas: (1) ya existía (un intento anterior sí la creó → avisada),
          // (2) no tocaba: la socia tiene apagados todos los canales de este aviso → NO es un fallo, no se reintenta,
          // (3) error real al crear → se reintenta tras caducar el reclamo. `publishDetallado` las distingue.
          const r = (Array.isArray(creadas) ? { creadas, omitidas: 0, fallos: 0 } : (creadas && typeof creadas === 'object' && 'creadas' in creadas ? creadas : { creadas: [null], omitidas: 0, fallos: 0 })) as { creadas: unknown[]; omitidas?: number; fallos?: number };
          if (r.creadas.length === 0) {
            const { data: previa } = await admin.from('notification').select('id')
              .eq('resource_type', 'tarifa_espera').eq('resource_id', o.id as string).like('dedup_key', `${dedupKey}:%`).limit(1);
            if (!previa?.length) {
              if ((r.fallos ?? 0) > 0 || (Array.isArray(creadas) && (r.omitidas ?? 0) === 0)) throw new Error('AVISO_NO_CREADO');
              omitidos++;
              await admin.rpc('tarifa_espera_marcar_avisada', { p_id: o.id as string });
              continue;
            }
          }
          await admin.rpc('tarifa_espera_marcar_avisada', { p_id: o.id as string });
          avisos++;
        } catch (e) {
          fallos++;
          console.error('[cuotas:espera] aviso', o.id, e instanceof Error ? e.message : e);
        }
      }
    } catch (e) {
      fallos++;
      console.error('[cuotas:espera]', planId, e instanceof Error ? e.message : e);
    }
  }
  // Filas ya cerradas (compradas, caducadas, canceladas): fuera a los 90 días.
  const corte = new Date(ahora.getTime() - 90 * 86_400_000).toISOString();
  const { error: eBorrar } = await admin.from('tarifa_espera').delete().in('estado', ['COMPRADA', 'EXPIRADA', 'CANCELADA']).lt('updated_at', corte);
  if (eBorrar) { fallos++; console.error('[cuotas:espera] limpiar', eBorrar.message); }
  return { ofertas, avisos, omitidos, pausados, fallos };
}
