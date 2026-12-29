import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashToken, TOKEN_VALIDO } from './enlaces.ts';
import { fichaVerificada } from './interruptor.ts';

/** El WhatsApp que pidió el enlace sigue unido a esa ficha, y ella en la lista de verificadas. */
export async function sigueVinculada(admin: SupabaseClient, studioId: string, socioId: string, contactoRef: string): Promise<boolean> {
  if (!fichaVerificada(process.env.WHATSAPP_VINCULACION_FICHAS, socioId)) return false;
  const { data, error } = await admin.from('whatsapp_identidades').select('origen')
    .eq('studio_id', studioId).eq('socio_id', socioId).eq('contacto_ref', contactoRef).eq('origen', 'vinculacion').limit(1);
  if (error) throw new Error(`whatsapp: identidades: ${error.message}`);
  return !!data?.length;
}

// El enlace de pago que se manda por WhatsApp: ligado a UNA alumna, UNA clase y UNA tarifa. El token va en la URL y solo se
// guarda su hash. El navegador no decide nada: `/api/stripe/checkout` toma de aquí el estudio, la socia, la clase y el plan
// (si el body trae otros, se rechaza) y el IMPORTE lo sigue decidiendo el checkout (si cambió, la pantalla lo enseña antes).

export interface EnlacePago {
  id: string; studioId: string; socioId: string; sesionId: string; planId: string;
  importeCentimos: number; expiraEn: string; contactoRef: string;
}

export type ResultadoEnlace = { ok: true; enlace: EnlacePago } | { ok: false; motivo: 'no-existe' | 'caducado' };

export async function resolverEnlacePago(admin: SupabaseClient, token: unknown): Promise<ResultadoEnlace> {
  if (typeof token !== 'string' || !TOKEN_VALIDO.test(token)) return { ok: false, motivo: 'no-existe' };
  const { data, error } = await admin.from('whatsapp_enlaces_pago')
    .select('id, studio_id, socio_id, sesion_id, plan_id, importe_centimos, expira_en, contacto_ref')
    .eq('token_hash', hashToken(token)).maybeSingle();
  if (error) throw new Error(`whatsapp: leer enlace de pago: ${error.message}`);
  if (!data) return { ok: false, motivo: 'no-existe' };
  if (new Date(data.expira_en as string).getTime() <= Date.now()) return { ok: false, motivo: 'caducado' };
  // La ficha tiene que seguir viva en ese estudio (suprimida = el enlace deja de servir).
  const { data: ficha } = await admin.from('socios').select('id').eq('id', data.socio_id as string)
    .eq('studio_id', data.studio_id as string).is('borrado_en', null).maybeSingle();
  if (!ficha || !(await sigueVinculada(admin, data.studio_id as string, data.socio_id as string, data.contacto_ref as string))) return { ok: false, motivo: 'no-existe' };
  return {
    ok: true,
    enlace: {
      id: data.id as string, studioId: data.studio_id as string, socioId: data.socio_id as string, sesionId: data.sesion_id as string,
      planId: data.plan_id as string, importeCentimos: data.importe_centimos as number, expiraEn: data.expira_en as string,
      contactoRef: data.contacto_ref as string,
    },
  };
}

/**
 * Para los caminos de rescate (conciliador, barrido), que no traen la metadata de la sesión: el enlace de WhatsApp de ESTA alumna
 * y ESTA clase cuyo checkout se abrió de verdad (`checkout_session_id`), sin avisar todavía y de las últimas 48 h. null si no hay
 * uno o hay dudas. Nunca lanza.
 */
export async function resolverEnlacePorPago(admin: SupabaseClient, p: { studioId: string; socioId: string; sesionId: string }): Promise<string | null> {
  try {
    const desde = new Date(Date.now() - 48 * 3_600_000).toISOString();
    const { data } = await admin.from('whatsapp_enlaces_pago').select('id')
      .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('sesion_id', p.sesionId)
      .not('checkout_session_id', 'is', null).is('notificado_en', null).gte('creado_en', desde)
      .order('creado_en', { ascending: false }).limit(1);
    return (data?.[0]?.id as string | undefined) ?? null;
  } catch { return null; }
}
