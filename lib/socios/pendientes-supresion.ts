// Único camino de escritura de `supresiones.terceros_pendientes`. Varias pasadas pueden coincidir (doble clic,
// repetición, barrido), así que nunca se escribe la lista a ciegas: se lee, se calcula sobre lo leído y solo se guarda
// si nadie ha tocado la fila. Si cambió, se vuelve a leer.
// Se compara la versión de la fila (`xmin`) y no la lista: el filtro viaja en la URL, y con unas cien entradas la
// puerta la rechaza y el pendiente no se podría volver a escribir.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TerceroPendiente } from './terceros-supresion.ts';

const INTENTOS = 5;

export const clavePendiente = (p: { tercero: string; ref: string }) => `${p.tercero}:${p.ref}`;

/**
 * Lo que queda tras una pasada: lo anotado que ella no ha tratado (lo añadió otra petición) más lo que a ella le sigue
 * pendiente. Solo se quita lo que esta pasada ha tratado.
 */
export function conservarAjenos(
  actual: readonly TerceroPendiente[], tratados: ReadonlySet<string>, quedan: readonly TerceroPendiente[],
): TerceroPendiente[] {
  const propias = new Set(quedan.map(clavePendiente));
  return [...actual.filter(p => !tratados.has(clavePendiente(p)) && !propias.has(clavePendiente(p))), ...quedan];
}

/** `null`: no se ha podido guardar. Quien llama no puede dar la supresión por hecha ni decir que ha quedado anotado. */
export async function escribirPendientes(
  admin: SupabaseClient, studioId: string, socioId: string,
  calcular: (actual: TerceroPendiente[]) => TerceroPendiente[],
  extra: (lista: TerceroPendiente[]) => Record<string, unknown> = () => ({}),
): Promise<TerceroPendiente[] | null> {
  for (let i = 0; i < INTENTOS; i++) {
    const { data, error } = await admin.from('supresiones').select('terceros_pendientes, xmin')
      .eq('studio_id', studioId).eq('socio_id', socioId).maybeSingle();
    if (error || !data) break;
    const actual = Array.isArray(data.terceros_pendientes) ? (data.terceros_pendientes as TerceroPendiente[]) : [];
    const lista = calcular(actual);
    const { data: guardada, error: errGuardar } = await admin.from('supresiones')
      .update({ terceros_pendientes: lista, ...extra(lista) })
      .eq('studio_id', studioId)
      .eq('socio_id', socioId)
      .eq('xmin', String(data.xmin))
      .select('socio_id');
    if (errGuardar) break;
    if (guardada?.length) return lista;
  }
  console.error('[supresion] no se pudieron registrar los terceros pendientes', socioId);
  return null;
}
