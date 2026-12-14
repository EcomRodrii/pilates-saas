import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio, masDias } from '../utils.ts';
import { estadoDeEvento, estadoResultante, type EstadoAprendizaje, type EventoDelNavegador, type TipoEvento } from './eventos.ts';

// Persistencia de la adopción (`activacion_eventos` y `activacion_aprendizaje`, migración 20261214184834).
// Cliente service-role: las tablas no tienen políticas para el cliente. El estudio y la persona salen SIEMPRE de
// la sesión, nunca del cuerpo. Idempotente: un evento por estudio, persona, tipo, clave y día.

type Admin = Pick<SupabaseClient, 'from'>;

export interface Aprendido { clave: string; estado: EstadoAprendizaje; hasta: string | null; actualizadoEn: string }

/** Apunta un evento y, si cambia lo que sabe la persona, su aprendizaje. Devuelve si quedó guardado. */
export async function apuntarEvento(
  admin: Admin, studioId: string, usuarioId: string, ev: { tipo: TipoEvento; clave: string; dias?: number }, ahora = new Date(),
): Promise<boolean> {
  const { error } = await admin.from('activacion_eventos').upsert(
    { studio_id: studioId, usuario_id: usuarioId, tipo: ev.tipo, clave: ev.clave },
    { onConflict: 'studio_id,usuario_id,tipo,clave,dia', ignoreDuplicates: true },
  );
  if (error) return false;
  const nuevo = estadoDeEvento(ev.tipo);
  if (!nuevo) return true;
  const { data, error: e2 } = await admin.from('activacion_aprendizaje').select('estado, hasta')
    .eq('studio_id', studioId).eq('usuario_id', usuarioId).eq('clave', ev.clave).maybeSingle();
  if (e2) return false;
  const actual = (data?.estado as EstadoAprendizaje | undefined) ?? null;
  const estado = estadoResultante(actual, nuevo);
  if (estado === actual && estado !== 'aplazada') return true;
  const hoy = hoyEnEstudio(ahora);
  const hasta = estado === 'aplazada' ? masDias(hoy, ev.dias ?? 7) : null;
  const { error: e3 } = await admin.from('activacion_aprendizaje').upsert(
    { studio_id: studioId, usuario_id: usuarioId, clave: ev.clave, estado, hasta, actualizado_en: ahora.toISOString() },
    { onConflict: 'studio_id,usuario_id,clave' },
  );
  return !e3;
}

export async function leerAprendido(admin: Admin, studioId: string, usuarioId: string): Promise<Aprendido[] | null> {
  const { data, error } = await admin.from('activacion_aprendizaje').select('clave, estado, hasta, actualizado_en')
    .eq('studio_id', studioId).eq('usuario_id', usuarioId).limit(500);
  if (error || !data) return null;
  return data.map(r => ({ clave: r.clave as string, estado: r.estado as EstadoAprendizaje, hasta: (r.hasta as string | null) ?? null, actualizadoEn: r.actualizado_en as string }));
}

export type { EventoDelNavegador };
