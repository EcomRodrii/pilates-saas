/** Medición de campañas: no cambia nada de lo que hace la pantalla. */
export const PARAMETROS_DE_MEDICION = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;

/**
 * Añade a un redirect interno los parámetros PERMITIDOS de la dirección vieja. Todo lo demás se descarta: hay
 * parámetros que hacen cosas en la pantalla de destino (`reservar`, `pagar`), y un enlace viejo no puede pedirlas.
 * La ruta la pone siempre el código (`destino`) y sus parámetros propios mandan sobre los del enlace.
 */
export function conQuery(destino: string, query: string | Record<string, string | string[] | undefined>, permitidos: readonly string[] = []): string {
  const [ruta, propios = ''] = destino.split('?');
  const llega = new URLSearchParams(typeof query === 'string' ? query : '');
  if (typeof query !== 'string') {
    for (const [clave, valor] of Object.entries(query)) for (const v of [valor ?? []].flat()) llega.append(clave, v);
  }
  const lista = new Set<string>([...PARAMETROS_DE_MEDICION, ...permitidos]);
  const todos = new URLSearchParams([...llega].filter(([clave]) => lista.has(clave)));
  for (const [clave, valor] of new URLSearchParams(propios)) todos.set(clave, valor);
  const cola = todos.toString();
  return cola ? `${ruta}?${cola}` : ruta;
}
