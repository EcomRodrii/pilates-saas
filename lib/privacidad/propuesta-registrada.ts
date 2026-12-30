// ¿Este texto es una propuesta automática que ya consta para esa persona? El
// origen se mira en el servidor, no en lo que diga la petición.

import type { SupabaseClient } from '@supabase/supabase-js';

const PAGINA = 1000;
const plano = (t: unknown) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim() : '');

/** Sin poder leer el registro se responde `true`: no se puede descartar que lo sea. */
export async function esPropuestaRegistrada(
  admin: SupabaseClient, studioId: string, socioIds: readonly string[], mensaje: unknown,
): Promise<boolean> {
  const buscado = plano(mensaje);
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await admin.from('automation_logs').select('mensaje_cliente')
      .eq('studio_id', studioId).in('socio_id', [...socioIds]).in('accion', ['OFRECER_DESCUENTO', 'PROPONER_PLAN'])
      .order('id').range(desde, desde + PAGINA - 1);
    if (error) return true;
    const lote = (data ?? []) as { mensaje_cliente: string | null }[];
    if (buscado && lote.some(l => plano(l.mensaje_cliente) === buscado)) return true;
    if (lote.length < PAGINA) return false;
  }
}
