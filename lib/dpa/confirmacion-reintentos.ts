import type { SupabaseClient } from '@supabase/supabase-js';
import { confirmarAceptacion, MS_RESERVA_ABANDONADA, type ResultadoConfirmacion } from './confirmacion-servidor.ts';
import type { ProveedorCorreo } from './confirmacion.ts';

// Barrido de REINTENTOS automáticos de la confirmación del acuerdo. Reutiliza `confirmarAceptacion` (reserva atómica por
// aceptación + clave de idempotencia del proveedor): un barrido que se cruza con otro, o con el reintento manual del panel,
// no puede duplicar el correo. Solo toca confirmaciones que no han salido: ENVIADA y OMITIDA no se vuelven a mirar.
// Con el envío apagado (`activa=false`) no hace nada ni llama a ningún proveedor.

export const MAX_INTENTOS_AUTOMATICOS = 5;
const BASE_ESPERA_MS = 5 * 60_000;

/** Espera antes del siguiente intento tras `intentos` ya hechos: 5 min, 15, 45, 2 h 15… (×3), tope 6 h. */
export function esperaTrasIntentos(intentos: number): number {
  if (intentos <= 0) return 0;
  return Math.min(BASE_ESPERA_MS * 3 ** (intentos - 1), 6 * 3_600_000);
}

export interface FilaPendiente { estado: string; intentos: number; actualizada_en: string }

export function tocaReintentar(f: FilaPendiente, ahora: Date, max = MAX_INTENTOS_AUTOMATICOS): boolean {
  const desde = ahora.getTime() - new Date(f.actualizada_en).getTime();
  if (f.estado === 'PENDIENTE') return f.intentos < max && desde >= esperaTrasIntentos(f.intentos);
  if (f.estado === 'FALLIDA') return f.intentos < max && desde >= esperaTrasIntentos(f.intentos);
  if (f.estado === 'ENVIANDO') return desde >= MS_RESERVA_ABANDONADA && f.intentos < max; // reserva abandonada (la función aún lo comprueba)
  return false;
}

export interface ResumenBarrido { activa: boolean; revisadas: number; intentadas: number; enviadas: number; fallidas: number; agotadas: number; errores: number }

export async function barrerConfirmacionesPendientes(
  admin: SupabaseClient,
  p: { activa: boolean; proveedor: ProveedorCorreo; urlPanel: string; ahora?: Date; lote?: number; max?: number; /** Solo estas aceptaciones (ensayos). */ ids?: string[] },
): Promise<ResumenBarrido> {
  const r: ResumenBarrido = { activa: p.activa, revisadas: 0, intentadas: 0, enviadas: 0, fallidas: 0, agotadas: 0, errores: 0 };
  if (!p.activa) return r;
  const ahora = p.ahora ?? new Date(), max = p.max ?? MAX_INTENTOS_AUTOMATICOS;
  let q = admin.from('dpa_confirmaciones').select('aceptacion_id, estado, intentos, actualizada_en')
    .in('estado', ['PENDIENTE', 'FALLIDA', 'ENVIANDO']).order('actualizada_en').limit(p.lote ?? 50);
  if (p.ids) q = q.in('aceptacion_id', p.ids);
  const { data, error } = await q;
  if (error) throw new Error(`barrido de confirmaciones: ${error.message}`);
  for (const f of (data ?? []) as (FilaPendiente & { aceptacion_id: string })[]) {
    r.revisadas++;
    if ((f.estado === 'FALLIDA' || f.estado === 'PENDIENTE') && f.intentos >= max) { r.agotadas++; continue; }
    if (!tocaReintentar(f, ahora, max)) continue;
    r.intentadas++;
    let res: ResultadoConfirmacion;
    try { res = await confirmarAceptacion(admin, { aceptacionId: f.aceptacion_id, activa: true, proveedor: p.proveedor, urlPanel: p.urlPanel, ahora }); }
    catch { r.errores++; continue; }
    if (res.estado === 'ENVIADA' && res.enviado) r.enviadas++;
    else if (res.estado === 'FALLIDA') r.fallidas++;
  }
  return r;
}
