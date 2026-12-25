// Buscar en Tentare Manager. PURO (sin `@/`): lo prueba el runner de Node.

/** Sin tildes ni mayúsculas: «Ángeles» y «angeles» son lo mismo. */
export const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

/** ¿Están todas las palabras buscadas, en cualquier orden y aunque estén a medias? */
export function coincide(q: string, ...textos: Array<string | null | undefined>): boolean {
  const palabras = llano(q).split(/\s+/).filter(Boolean);
  const donde = llano(textos.filter(Boolean).join(' '));
  return palabras.length > 0 && palabras.every((p) => donde.includes(p));
}

interface ClaseBuscable { inicio: string; fin: string; tipo: string; instructora?: string | null; sala?: string | null }

/** Las clases que quedan por dar y responden a lo buscado (clase, quién la da o sala), en orden de hora. */
export function buscarClases<T extends ClaseBuscable>(clases: readonly T[], q: string, ahoraMs: number, tope = 20): T[] {
  return clases
    .filter((c) => Date.parse(c.fin) > ahoraMs && coincide(q, c.tipo, c.instructora, c.sala))
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))
    .slice(0, tope);
}
