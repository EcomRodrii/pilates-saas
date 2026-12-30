// Quién no puede recibir nada comercial elegido por su comportamiento: se opuso
// al perfilado (art. 21, el interruptor de su ficha o una solicitud) o pidió
// limitar el uso de sus datos (art. 18, solicitud no rechazada). Siempre por ID.
//
// ⚠️ Si la lectura FALLA se lanza: una lista vacía por error escribiría justo a
// quien dijo que no. Quien llama aplaza el marketing, nunca lo transaccional.

import type { SupabaseClient } from '@supabase/supabase-js';

const PAGINA = 1000;

async function leerIds(
  consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  columna: string,
): Promise<string[]> {
  const ids: string[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await consulta(desde, desde + PAGINA - 1);
    if (error) throw new Error(`No se pudo leer la oposición al perfilado: ${error.message}`);
    const lote = (data ?? []) as Record<string, string>[];
    ids.push(...lote.map(f => f[columna]));
    if (lote.length < PAGINA) return ids;
  }
}

/** Con `socioId`, solo mira a esa persona. */
export async function leerSinMarketing(admin: SupabaseClient, studioId: string, socioId?: string): Promise<Set<string>> {
  const [opuestas, solicitudes] = await Promise.all([
    leerIds((d, h) => {
      let q = admin.from('socios').select('id').eq('studio_id', studioId).eq('excluir_de_perfilado', true);
      if (socioId) q = q.eq('id', socioId);
      return q.order('id').range(d, h);
    }, 'id'),
    leerIds((d, h) => {
      let q = admin.from('solicitudes_derechos').select('socio_id').eq('studio_id', studioId)
        .in('tipo', ['oposicion', 'limitacion']).in('estado', ['pendiente', 'resuelta']);
      if (socioId) q = q.eq('socio_id', socioId);
      return q.order('id').range(d, h);
    }, 'socio_id'),
  ]);
  return new Set([...opuestas, ...solicitudes]);
}
