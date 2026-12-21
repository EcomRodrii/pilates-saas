// Leer TODO lo que el barrido necesita, o decir que no se pudo. Sin imports de la app: se prueba sola.
//
// ⚠️ Una lectura de PostgREST que se trunca (tope de filas del proyecto) o falla NO da error por sí sola: devuelve
// menos filas. El barrido calcula «huecos sin usar» restando lo que ve, así que con una semana incompleta vería
// menos usos de los reales y concedería derechos que no corresponden. Por eso aquí un `.limit(5000)` no basta:
// lo que demuestra que está completa es el RECUENTO EXACTO que devuelve la propia consulta, comparado con lo leído.

export interface PaginaLeida<T> {
  data: T[] | null;
  error: unknown;
  /** Total de filas que casan con el filtro (`count: 'exact'`). */
  count: number | null;
}

export type LecturaCompleta<T> = { ok: true; filas: T[] } | { ok: false; motivo: string };

const PAGINA = 1000;
const MAX_PAGINAS = 500;

/**
 * Pide páginas hasta tenerlas todas. `pedir(desde, hasta)` debe ser la consulta con `count: 'exact'`, ordenada de
 * forma estable (por id) y con `.range(desde, hasta)`. Falla cerrado: un error, un recuento ausente, más páginas de
 * las admitidas o un total que no coincide con lo leído devuelven `ok: false`, y quien llama no concede nada.
 */
export async function leerCompleto<T>(
  pedir: (desde: number, hasta: number) => PromiseLike<PaginaLeida<T>>,
): Promise<LecturaCompleta<T>> {
  const filas: T[] = [];
  let total: number | null = null;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    // `desde = filas.length` y no `pagina * PAGINA`: si el proyecto topa las respuestas por debajo de 1.000, la página
    // siguiente empieza donde terminó la anterior en vez de saltarse filas.
    const desde = filas.length;
    let res: PaginaLeida<T>;
    try {
      res = await pedir(desde, desde + PAGINA - 1);
    } catch (e) {
      return { ok: false, motivo: `la consulta lanzó: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (res.error) return { ok: false, motivo: 'la consulta devolvió un error' };
    if (!res.data) return { ok: false, motivo: 'la consulta no devolvió datos' };
    if (typeof res.count !== 'number') return { ok: false, motivo: 'la consulta no devolvió el recuento exacto' };
    total = res.count;
    filas.push(...res.data);
    if (filas.length >= total) break;
    if (res.data.length === 0) return { ok: false, motivo: 'una página vacía antes de llegar al total' };
  }
  if (total === null || filas.length !== total) {
    return { ok: false, motivo: `se leyeron ${filas.length} filas de ${total ?? '?'}` };
  }
  return { ok: true, filas };
}

/** Trocea una lista para los `.in(...)`: una URL con cientos de ids también falla, y en silencio. */
export function enTandas<T>(lista: readonly T[], tam: number): T[][] {
  const tandas: T[][] = [];
  for (let i = 0; i < lista.length; i += tam) tandas.push(lista.slice(i, i + tam));
  return tandas;
}

/** Lee por tandas de ids y junta el resultado; basta que una tanda falle para que todo falle. */
export async function leerCompletoPorTandas<T>(
  ids: readonly string[],
  tam: number,
  pedir: (tanda: string[], desde: number, hasta: number) => PromiseLike<PaginaLeida<T>>,
): Promise<LecturaCompleta<T>> {
  const todas: T[] = [];
  for (const tanda of enTandas(ids, tam)) {
    const r = await leerCompleto<T>((d, h) => pedir(tanda, d, h));
    if (!r.ok) return r;
    todas.push(...r.filas);
  }
  return { ok: true, filas: todas };
}
