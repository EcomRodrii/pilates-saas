// Lectura y escritura de la invitación (SERVER-ONLY, service-role: la tabla no tiene permisos para el navegador).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cambiosPorAccion, faseInvitacion, type AccionInvitacion, type FaseInvitacion, type FilaInvitacion, type OrigenClic,
} from './invitacion-resena.ts';

const COLUMNAS = 'id, studio_id, actualizada_en, elegible_en, mostrada_en, recordatorio_en, pospuesta_en, baja_en, clic_en, clic_plataforma, clic_origen';
type FilaBd = FilaInvitacion & { id: string; studio_id: string | null; actualizada_en: string };

async function leer(db: SupabaseClient, titularId: string): Promise<FilaBd | null> {
  const { data, error } = await db.from('resenas_saas_invitaciones').select(COLUMNAS).eq('titular_id', titularId).maybeSingle();
  if (error) throw new Error(`resenas_saas_invitaciones: ${error.message}`);
  return data as FilaBd | null;
}

export async function faseDeTitular(db: SupabaseClient, titularId: string, ahora: Date = new Date()): Promise<FaseInvitacion | null> {
  const f = await leer(db, titularId);
  const fase = f ? faseInvitacion(f, ahora) : null;
  return fase && await sigueSiendoReal(db, titularId, f!.studio_id) ? fase : null;
}

/** Se le invitó hace días: si desde entonces es del equipo de Tentare o su estudio es demo o está cerrado, ya no se le pide. */
async function sigueSiendoReal(db: SupabaseClient, titularId: string, studioId: string | null): Promise<boolean> {
  if (!studioId) return false;
  const [equipo, estudio] = await Promise.all([
    db.from('plataforma_admin').select('auth_user_id').eq('auth_user_id', titularId).maybeSingle(),
    db.from('studios').select('es_demo, suspendido_en, supresion_pedida_en, contrato_terminado_en').eq('id', studioId).maybeSingle(),
  ]);
  const error = equipo.error ?? estudio.error;
  if (error) throw new Error(`resenas_saas_invitaciones: ${error.message}`);
  const s = estudio.data;
  return !equipo.data && Boolean(s) && !s!.es_demo && !s!.suspendido_en && !s!.supresion_pedida_en && !s!.contrato_terminado_en;
}

/**
 * Apunta la acción. Dos pestañas a la vez no se pisan: se escribe solo si la fila sigue como se leyó
 * (`actualizada_en`) y, si no, se relee. `true` = quedó apuntado ahora; `false` = no había nada que apuntar.
 */
export async function apuntarAccion(
  db: SupabaseClient,
  p: { titularId: string; studioId: string; accion: AccionInvitacion; clic?: { plataforma: string; origen: OrigenClic }; ahora?: Date },
): Promise<boolean> {
  for (let intento = 0; intento < 4; intento++) {
    const ahora = p.ahora ?? new Date();
    const fila = await leer(db, p.titularId);
    if (!fila) {
      // Sin invitación solo cuenta quien entra por la Ayuda: así ya no se le pide después.
      if (p.accion !== 'abrir' || p.clic?.origen !== 'ayuda') return false;
      const { error } = await db.from('resenas_saas_invitaciones').insert({
        titular_id: p.titularId, studio_id: p.studioId,
        clic_en: ahora.toISOString(), clic_plataforma: p.clic.plataforma, clic_origen: 'ayuda',
      });
      if (!error) return true;
      if (error.code === '23505') continue; // la creó otra petición: se relee
      throw new Error(`resenas_saas_invitaciones: ${error.message}`);
    }
    const cambios = cambiosPorAccion(fila, p.accion, ahora, p.clic);
    if (!cambios) return false;
    const { data, error } = await db.from('resenas_saas_invitaciones')
      .update({ ...cambios, actualizada_en: new Date().toISOString() })
      .eq('id', fila.id).eq('actualizada_en', fila.actualizada_en).select('id');
    if (error) throw new Error(`resenas_saas_invitaciones: ${error.message}`);
    if (data?.length) return true;
  }
  throw new Error('resenas_saas_invitaciones: demasiadas escrituras a la vez');
}
