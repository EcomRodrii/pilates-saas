// Cómo se dice una cuota repartida por actividad. Puro: lo usan la app de la alumna, la web de venta y el widget.
type Grupo = { sesiones: number; tipos: readonly string[] };
type Nombres = ReadonlyMap<string, string> | Record<string, string>;

const nombreDe = (nombres: Nombres, id: string): string | undefined =>
  nombres instanceof Map ? nombres.get(id) : (nombres as Record<string, string>)[id];

function enLista(partes: string[], ultima: 'y' | 'o'): string {
  return partes.length <= 1 ? (partes[0] ?? '') : `${partes.slice(0, -1).join(', ')} ${ultima} ${partes[partes.length - 1]}`;
}

/** «Yoga o Pilates Fuerza». Un tipo sin nombre conocido no se escribe con su id: no se escribe. */
export function actividadesDe(tipos: readonly string[], nombres: Nombres): string {
  return enLista(tipos.map((t) => nombreDe(nombres, t)).filter((n): n is string => !!n), 'o');
}

const sesiones = (n: number) => `${n} ${n === 1 ? 'sesión' : 'sesiones'}`;

/**
 * «2 de Reformer y 2 de Yoga o Pilates Fuerza, al mes»; sin los nombres, «4 sesiones al mes». `null` sin reparto.
 * Con `soloTipo`, solo la fila de esa actividad: «2 sesiones al mes de Yoga o Pilates Fuerza».
 */
export function textoReparto(
  grupos: readonly Grupo[] | null | undefined, nombres: Nombres, opciones: { soloTipo?: string | null } = {},
): string | null {
  if (!grupos?.length) return null;
  if (opciones.soloTipo) {
    const g = grupos.find((x) => x.tipos.includes(opciones.soloTipo!));
    if (!g) return null;
    const acts = actividadesDe(g.tipos, nombres);
    return acts ? `${sesiones(g.sesiones)} al mes de ${acts}` : `${sesiones(g.sesiones)} al mes`;
  }
  const filas = grupos.map((g) => ({ n: g.sesiones, acts: actividadesDe(g.tipos, nombres) }));
  if (filas.some((f) => !f.acts)) return `${sesiones(grupos.reduce((t, g) => t + g.sesiones, 0))} al mes`;
  return `${enLista(filas.map((f) => `${f.n} de ${f.acts}`), 'y')}, al mes`;
}

/** «Te quedan 1 de 2». Nunca negativo: si el estudio le apuntó una de más, se dice que no le quedan. */
export function textoQuedan(sesionesFila: number, usadas: number): string {
  const q = Math.max(0, sesionesFila - usadas);
  if (q === 0) return `Has usado tus ${sesionesFila}`;
  return q === 1 ? `Te queda 1 de ${sesionesFila}` : `Te quedan ${q} de ${sesionesFila}`;
}
