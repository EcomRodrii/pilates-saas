// Las consultas sin atender que carga el panel. La base de datos devuelve como mucho 1000 filas por petición: pidiéndolas de
// la más antigua a la más nueva, a partir de la 1001 lo recién llegado no se vería. Se piden las más RECIENTES y se
// devuelven en el orden de siempre (primero la que más lleva esperando).

import type { SupabaseClient } from '@supabase/supabase-js';

export const NUEVAS_MAX = 1000;

/** Lo que se avisa cuando hay más de las que caben. null = están todas. */
export function avisoSinCargar(sinCargar: number): string | null {
  if (sinCargar <= 0) return null;
  if (sinCargar === 1) return 'Se ven las consultas más recientes. Queda 1 más antigua sin cargar: aparecerá al atender o descartar.';
  return `Se ven las consultas más recientes. Quedan ${sinCargar.toLocaleString('es-ES')} más antiguas sin cargar: irán apareciendo al atender o descartar.`;
}

export async function filasNuevas(cliente: SupabaseClient, studioId: string, columnas: string) {
  const { data, error, count } = await cliente.from('consultas_contacto').select(columnas, { count: 'exact' })
    .eq('studio_id', studioId).eq('estado', 'nueva')
    .order('creada_en', { ascending: false }).limit(NUEVAS_MAX);
  const filas = Array.isArray(data) ? [...data].reverse() as unknown[] : null;
  // Las que hay en la base y no han venido.
  return { data: filas, error, sinCargar: Math.max(0, (count ?? 0) - (filas?.length ?? 0)) };
}
