// Origen de la lista de estudios que decide qué carpetas de R2 sobran. Una lista
// «local» (fichero) no demuestra de qué proyecto viene ni si está completa; por
// eso el borrado SOLO acepta la lista leída en directo, en lectura, del proyecto
// de producción esperado, y comprobada contra el total que declara PostgREST.
export const PROYECTO_PRODUCCION = 'dwqvdycjcffqwfkzapvi';
const PAGINA = 1000;

/** `https://<ref>.supabase.co` → `<ref>`; cualquier otra cosa (proxy, local, otro host) → null. */
export function refDeUrlSupabase(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    const m = u.hostname.match(/^([a-z0-9]{20})\.supabase\.co$/);
    return m ? m[1] : null;
  } catch { return null; }
}

export interface ListaEstudios { proyecto: string; ids: string[]; total: number; generadoEn: string }

/**
 * Lee TODOS los id de `studios` con GET (solo lectura), paginando. Lanza si el
 * proyecto no es el esperado, si una página falla, si el total no se conoce o si
 * lo recibido no es exactamente el total (lista parcial, duplicados, cambios a
 * mitad de lectura).
 */
export async function leerEstudiosEnLectura(
  url: string,
  claveServicio: string,
  opciones: { fetchFn?: typeof fetch; ahora?: () => Date; proyectoEsperado?: string } = {},
): Promise<ListaEstudios> {
  const esperado = opciones.proyectoEsperado ?? PROYECTO_PRODUCCION;
  const proyecto = refDeUrlSupabase(url);
  if (proyecto !== esperado) throw new Error(`El origen no es el proyecto de producción esperado (${proyecto ?? 'URL no válida'}).`);
  if (!claveServicio) throw new Error('Falta la clave de lectura de Supabase.');
  const f = opciones.fetchFn ?? fetch;
  const ids: string[] = [];
  let total: number | null = null;
  for (let desde = 0; ; desde += PAGINA) {
    const res = await f(`${url.replace(/\/$/, '')}/rest/v1/studios?select=id&order=id.asc`, {
      method: 'GET',
      headers: { apikey: claveServicio, Authorization: `Bearer ${claveServicio}`, Prefer: 'count=exact', Range: `${desde}-${desde + PAGINA - 1}`, 'Range-Unit': 'items' },
    });
    if (!res.ok) throw new Error(`Supabase respondió ${res.status} al leer los estudios.`);
    const t = Number((res.headers.get('content-range') ?? '').split('/')[1]);
    if (!Number.isInteger(t) || t < 0) throw new Error('Supabase no informó del total de estudios: no se puede comprobar que la lista esté completa.');
    if (total !== null && t !== total) throw new Error('El total de estudios cambió durante la lectura: repite la operación.');
    total = t;
    const filas = (await res.json()) as unknown;
    if (!Array.isArray(filas) || !filas.every(r => r && typeof (r as { id?: unknown }).id === 'string')) throw new Error('Respuesta de estudios con formato inesperado.');
    for (const r of filas as { id: string }[]) ids.push(r.id);
    if (filas.length < PAGINA || ids.length >= total) break;
  }
  if (total === null || total === 0) throw new Error('Supabase devolvió 0 estudios: no se puede decidir qué carpetas sobran.');
  if (new Set(ids).size !== ids.length) throw new Error('La lista de estudios tiene id repetidos.');
  if (ids.length !== total) throw new Error(`Lista de estudios incompleta: recibidos ${ids.length} de ${total}.`);
  return { proyecto, ids, total, generadoEn: (opciones.ahora?.() ?? new Date()).toISOString() };
}
