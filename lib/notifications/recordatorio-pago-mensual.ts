// Recordatorio de cuota mensual pendiente: qué pasó al intentar crearlo.
//
// `publish` se traga los errores y devuelve [] tanto si el aviso YA existía (clave
// de deduplicación) como si falló o la alumna lo tiene apagado. Quien lo llama no
// podía distinguirlos, y anotaba EJECUTADO en todos: un fallo transitorio dejaba a
// la alumna sin recordatorio el resto del mes (el motor da por avisada a quien
// tiene un log que no sea FALLIDO). Aquí se miran las dos cosas que sí se pueden
// saber antes de publicar —si ya existía y si tiene cuenta— y lo demás es «no creado».
import type { SupabaseClient } from '@supabase/supabase-js';

export type ResultadoRecordatorioPagoMensual = 'creado' | 'ya-existia' | 'sin-cuenta' | 'no-creado';

export interface ParamsRecordatorioPagoMensual { studioId: string; socioId: string; mes: string }

/** La clave que se pasa a `publish`; `inapp.ts` le añade `:<identidad>` al guardarla. */
export function claveRecordatorioPagoMensual(p: ParamsRecordatorioPagoMensual): string {
  return `pago-mensual-pendiente:${p.studioId}:${p.socioId}:${p.mes}`;
}

export async function resolverRecordatorioPagoMensual(
  admin: SupabaseClient,
  p: ParamsRecordatorioPagoMensual,
  publicar: () => Promise<number>,
): Promise<ResultadoRecordatorioPagoMensual> {
  try {
    const { data: previa, error: errPrevia } = await admin.from('notification').select('id')
      .eq('studio_id', p.studioId).like('dedup_key', `${claveRecordatorioPagoMensual(p)}:%`).limit(1);
    if (errPrevia) return 'no-creado';
    if (previa && previa.length > 0) return 'ya-existia';

    const { data: socio, error: errSocio } = await admin.from('socios').select('auth_user_id')
      .eq('id', p.socioId).eq('studio_id', p.studioId).maybeSingle();
    if (errSocio || !socio) return 'no-creado';
    if (!socio.auth_user_id) return 'sin-cuenta';

    return (await publicar()) > 0 ? 'creado' : 'no-creado';
  } catch {
    return 'no-creado';
  }
}
