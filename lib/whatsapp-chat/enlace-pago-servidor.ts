import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashToken, TOKEN_VALIDO } from './enlaces.ts';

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
  if (!ficha) return { ok: false, motivo: 'no-existe' };
  return {
    ok: true,
    enlace: {
      id: data.id as string, studioId: data.studio_id as string, socioId: data.socio_id as string, sesionId: data.sesion_id as string,
      planId: data.plan_id as string, importeCentimos: data.importe_centimos as number, expiraEn: data.expira_en as string,
      contactoRef: data.contacto_ref as string,
    },
  };
}
