// Fichas que una clienta se creó sola al entrar en la app porque su estudio no tenía su correo, y la ficha del estudio
// con la que casarlas. La sugerencia es SOLO una sugerencia: la unión la confirma una persona del estudio.

export interface FichaMinima { id: string; nombre: string; apellidos?: string | null }
export type Seguridad = 'alta' | 'media' | 'ninguna';
export interface Sugerencia { nuevaId: string; destinoId: string | null; seguridad: Seguridad }

/** Minúsculas, sin tildes ni «(pendiente)», espacios colapsados. */
export function claveDeNombre(f: FichaMinima): string {
  return `${f.nombre} ${f.apellidos ?? ''}`
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const palabras = (f: FichaMinima) => claveDeNombre(f).split(' ').filter(Boolean);

/**
 * `alta`: mismo nombre completo y una sola candidata. `media`: todas las palabras de la ficha del estudio están en el nombre
 * de la nueva («Amanda» en «Amanda García») y es la única que lo cumple. Con dos o más candidatas no se sugiere ninguna.
 */
export function sugerirUniones(nuevas: readonly FichaMinima[], candidatas: readonly FichaMinima[]): Sugerencia[] {
  return nuevas.map((n) => {
    const nuevaPalabras = palabras(n);
    const iguales = candidatas.filter((c) => claveDeNombre(c) === claveDeNombre(n));
    if (iguales.length === 1) return { nuevaId: n.id, destinoId: iguales[0].id, seguridad: 'alta' as const };
    if (iguales.length > 1) return { nuevaId: n.id, destinoId: null, seguridad: 'ninguna' as const };
    const contenidas = candidatas.filter((c) => {
      const p = palabras(c);
      return p.length > 0 && p.every((w) => nuevaPalabras.includes(w));
    });
    if (contenidas.length === 1) return { nuevaId: n.id, destinoId: contenidas[0].id, seguridad: 'media' as const };
    return { nuevaId: n.id, destinoId: null, seguridad: 'ninguna' as const };
  });
}

/**
 * Solo se avisa de una ficha nueva si el estudio tiene alguna sin correo que PUEDA ser la misma persona (comparten alguna
 * palabra del nombre). Sin eso, cualquier clienta nueva de verdad salía como duplicada, con la lista para unir vacía o
 * llena de nombres que no eran ella, y no había forma de quitar el aviso.
 */
export function conPosibleFicha<T extends FichaMinima>(nuevas: readonly T[], candidatas: readonly FichaMinima[]): T[] {
  const delEstudio = new Set(candidatas.flatMap(palabras).filter((w) => w.length > 2));
  return nuevas.filter((n) => palabras(n).some((w) => delEstudio.has(w)));
}
