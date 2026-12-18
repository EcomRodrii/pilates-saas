import type { SupabaseClient } from '@supabase/supabase-js';
import { construirConfirmacion, claveIdempotenciaConfirmacion, type ProveedorCorreo } from './confirmacion.ts';

// Envío IDEMPOTENTE de la confirmación de aceptación del acuerdo. Una fila por aceptación en `dpa_confirmaciones`:
//  · se crea PENDIENTE (insert … on conflict do nothing);
//  · quien quiere enviar la RESERVA con un compare-and-set (estado + intentos) → solo una petición gana;
//  · el proveedor recibe además una clave de idempotencia fija por aceptación (segunda barrera);
//  · ENVIADA no vuelve a enviar nunca; FALLIDA se puede reintentar; una reserva ENVIANDO abandonada se recupera
//    pasado `MS_RESERVA_ABANDONADA`.
// Si el envío está desactivado (`activa=false`) solo deja la fila PENDIENTE: no llama a ningún proveedor.
// La aceptación ya es válida con o sin correo: nada de esto puede deshacerla.

export type EstadoConfirmacion = 'PENDIENTE' | 'ENVIANDO' | 'ENVIADA' | 'FALLIDA' | 'OMITIDA';
export interface ResultadoConfirmacion { estado: EstadoConfirmacion; enviado: boolean; error?: string }
export const MS_RESERVA_ABANDONADA = 15 * 60_000;

interface Fila { estado: EstadoConfirmacion; intentos: number; actualizada_en: string }

export async function confirmarAceptacion(
  admin: SupabaseClient,
  p: { aceptacionId: string; activa: boolean; proveedor: ProveedorCorreo; urlPanel: string; ahora?: Date },
): Promise<ResultadoConfirmacion> {
  const ahora = p.ahora ?? new Date();
  const ac = await admin.from('dpa_aceptaciones')
    .select('id, studio_id, version_hash, aceptada_en, estudio_identidad, email_firmante, email_verificado')
    .eq('id', p.aceptacionId).maybeSingle();
  if (ac.error || !ac.data) throw new Error(`confirmacion: no se lee la aceptación (${ac.error?.message ?? 'no existe'})`);
  const a = ac.data as { id: string; studio_id: string; version_hash: string; aceptada_en: string;
    estudio_identidad: { razonSocial?: string; nif?: string } | null; email_firmante: string | null; email_verificado: boolean | null };

  const ins = await admin.from('dpa_confirmaciones')
    .upsert({ aceptacion_id: a.id, studio_id: a.studio_id }, { onConflict: 'aceptacion_id', ignoreDuplicates: true });
  if (ins.error) throw new Error(`confirmacion: ${ins.error.message}`);

  const lee = async (): Promise<Fila> => {
    const r = await admin.from('dpa_confirmaciones').select('estado, intentos, actualizada_en').eq('aceptacion_id', a.id).single();
    if (r.error || !r.data) throw new Error(`confirmacion: ${r.error?.message ?? 'sin fila'}`);
    return r.data as Fila;
  };
  const actual = await lee();
  if (!p.activa) return { estado: actual.estado, enviado: false };
  if (actual.estado === 'ENVIADA' || actual.estado === 'OMITIDA') return { estado: actual.estado, enviado: false };
  if (actual.estado === 'ENVIANDO' && ahora.getTime() - new Date(actual.actualizada_en).getTime() < MS_RESERVA_ABANDONADA) {
    return { estado: 'ENVIANDO', enviado: false };
  }

  // Reserva atómica: solo gana quien ve exactamente el estado e intentos que leyó.
  const reserva = await admin.from('dpa_confirmaciones')
    .update({ estado: 'ENVIANDO', intentos: actual.intentos + 1, actualizada_en: ahora.toISOString(), proveedor: p.proveedor.nombre })
    .eq('aceptacion_id', a.id).eq('estado', actual.estado).eq('intentos', actual.intentos).select('aceptacion_id');
  if (reserva.error) throw new Error(`confirmacion: ${reserva.error.message}`);
  if (!reserva.data?.length) return { estado: (await lee()).estado, enviado: false };

  const cierra = async (campos: Record<string, unknown>) => {
    const r = await admin.from('dpa_confirmaciones').update({ ...campos, actualizada_en: new Date().toISOString() })
      .eq('aceptacion_id', a.id).eq('estado', 'ENVIANDO');
    if (r.error) throw new Error(`confirmacion: ${r.error.message}`);
  };

  // Solo a la cuenta que aceptó, y solo si su correo está verificado.
  if (!a.email_firmante || a.email_verificado !== true) {
    await cierra({ estado: 'OMITIDA', ultimo_error: 'sin correo verificado de la persona que aceptó' });
    return { estado: 'OMITIDA', enviado: false, error: 'sin correo verificado' };
  }
  const v = await admin.from('dpa_versiones').select('version, hash').eq('hash', a.version_hash).single();
  if (v.error || !v.data) { await cierra({ estado: 'FALLIDA', ultimo_error: 'no se lee la versión aceptada' }); return { estado: 'FALLIDA', enviado: false, error: 'versión no legible' }; }

  const msg = construirConfirmacion({
    aceptacionId: a.id, version: v.data.version as string, versionHash: v.data.hash as string, aceptadaEn: a.aceptada_en,
    estudio: { razonSocial: a.estudio_identidad?.razonSocial ?? '', nif: a.estudio_identidad?.nif ?? '' }, urlPanel: p.urlPanel,
  });
  let r;
  try {
    r = await p.proveedor.enviar({ to: a.email_firmante, ...msg, idempotencyKey: claveIdempotenciaConfirmacion(a.id) });
  } catch (e) { r = { ok: false as const, error: e instanceof Error ? e.message : 'error al enviar' }; }
  if (!r.ok) {
    await cierra({ estado: 'FALLIDA', ultimo_error: (r.error ?? 'error').slice(0, 300) });
    return { estado: 'FALLIDA', enviado: false, error: r.error };
  }
  await cierra({ estado: 'ENVIADA', proveedor_mensaje_id: r.id ?? null, enviada_en: new Date().toISOString(), ultimo_error: null });
  return { estado: 'ENVIADA', enviado: true };
}

// REINTENTO de la confirmación por la persona autorizada. La aceptación NO se vuelve a firmar ni a crear: se localiza
// la última aceptación DEL ESTUDIO DE LA SESIÓN (el estudio sale de la sesión, nunca del cuerpo, así que no se puede
// apuntar a la de otro) y se pasa por `confirmarAceptacion`, que ya es idempotente (CAS + clave del proveedor).
// Devuelve el estado antes/después para que la ruta lo anote en el libro de auditoría.
export type ResultadoReintento =
  | { ok: false; codigo: 'SIN_ACEPTACION' }
  | { ok: true; aceptacionId: string; antes: { estado: EstadoConfirmacion | null; intentos: number }; despues: ResultadoConfirmacion & { intentos: number } };

export async function reintentarConfirmacion(
  admin: SupabaseClient,
  p: { studioId: string; activa: boolean; proveedor: ProveedorCorreo; urlPanel: string; ahora?: Date },
): Promise<ResultadoReintento> {
  const a = await admin.from('dpa_aceptaciones').select('id').eq('studio_id', p.studioId)
    .order('aceptada_en', { ascending: false }).limit(1).maybeSingle();
  if (a.error) throw new Error(`confirmacion: ${a.error.message}`);
  if (!a.data) return { ok: false, codigo: 'SIN_ACEPTACION' };
  const id = (a.data as { id: string }).id;
  const estado = async () => {
    const r = await admin.from('dpa_confirmaciones').select('estado, intentos').eq('aceptacion_id', id).maybeSingle();
    if (r.error) throw new Error(`confirmacion: ${r.error.message}`);
    return (r.data as { estado: EstadoConfirmacion; intentos: number } | null) ?? { estado: null, intentos: 0 };
  };
  const antes = await estado();
  const r = await confirmarAceptacion(admin, { aceptacionId: id, activa: p.activa, proveedor: p.proveedor, urlPanel: p.urlPanel, ahora: p.ahora });
  return { ok: true, aceptacionId: id, antes, despues: { ...r, intentos: (await estado()).intentos } };
}
