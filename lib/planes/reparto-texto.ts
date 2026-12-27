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

const sinNivel = (nombre: string) => nombre.split(' · ')[0].trim();
/** Un principio común que acaba así no nombra nada («Clase de»). */
const NO_NOMBRAN = new Set(['a', 'al', 'clase', 'clases', 'con', 'de', 'del', 'el', 'en', 'la', 'o', 'para', 'y']);

/**
 * Cómo se llama cada fila en el saldo. Sin niveles y, si sus clases empiezan igual, solo eso («Reformer»). Nunca se
 * acorta si fuera de la fila hay una actividad que se leería igual: le atribuiría una clase que la cuota no cubre.
 *
 * `nombres` son TODAS las actividades del estudio: con menos, esa comprobación no vale.
 */
export function etiquetasDeFilas(grupos: readonly { tipos: readonly string[] }[], nombres: ReadonlyMap<string, string>): string[] {
  return grupos.map((g) => {
    const cortas = [...new Set(g.tipos.map((t) => nombres.get(t)).filter((n): n is string => !!n).map(sinNivel))];
    const ajenas = [...nombres].filter(([id]) => !g.tipos.includes(id)).map(([, n]) => sinNivel(n));
    // Un nombre corto que además es, o empieza, otra actividad no cubierta se leería como si la incluyera.
    const pisa = (corto: string) => ajenas.some((a) => `${a} `.startsWith(`${corto} `));
    if (cortas.some(pisa)) return actividadesDe(g.tipos, nombres);
    if (cortas.length > 1) {
      const palabras = cortas.map((n) => n.split(' '));
      let i = 0;
      while (palabras.every((p) => i < p.length && p[i] === palabras[0][i])) i++;
      const comun = palabras[0].slice(0, i).join(' ');
      if (i && !NO_NOMBRAN.has(palabras[0][i - 1].toLowerCase()) && !pisa(comun)) return comun;
    }
    return enLista(cortas, 'o');
  });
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

/**
 * La cuota repartida en UNA línea corta: la descripción que escribió el estudio («2 clases de Reformer + 2 clases de
 * Yoga o Pilates Fuerza al mes») o, si no la hay, «4 sesiones al mes». Los nombres de las clases van aparte, en
 * `clasesDeCuota`: con nueve clases con su nivel, enumerarlas aquí era un párrafo.
 *
 * ⚠️ La descripción es texto libre (en el panel es «el argumento de venta»): solo resume la cuota si dice las
 * cantidades de todas sus filas. «Perfecto para empezar», o un «2 + 2» que se quedó atrás al cambiar el reparto, no
 * sustituyen a la cifra.
 */
export function resumenReparto(grupos: readonly Grupo[], descripcion: string | null | undefined): string {
  const texto = descripcion?.trim() ?? '';
  const cifras: string[] = texto.match(/\d+/g) ?? [];
  if (texto && grupos.every((g) => cifras.includes(String(g.sesiones)))) return texto;
  return `${sesiones(grupos.reduce((t, g) => t + g.sesiones, 0))} al mes`;
}

export interface ClasesIncluidas {
  /** «2 al mes, a elegir entre», o `null` si la cuota no reparte sesiones. */
  titulo: string | null;
  clases: string[];
}

/**
 * Qué clases entran en una cuota, con su nombre completo y por filas si las reparte. Vacío = entran todas, o hay una
 * fila cuyas clases no se saben nombrar: enseñar solo la otra diría que es todo lo que incluye.
 */
export function clasesDeCuota(
  plan: { repartoSesiones?: readonly Grupo[] | null; tiposClaseIds?: readonly string[] }, nombres: Nombres,
): ClasesIncluidas[] {
  const conNombre = (tipos: readonly string[]) => tipos.map((t) => nombreDe(nombres, t)).filter((n): n is string => !!n);
  const filas: ClasesIncluidas[] = plan.repartoSesiones?.length
    ? plan.repartoSesiones.map((g) => {
        const clases = conNombre(g.tipos);
        return { titulo: `${g.sesiones} al mes${clases.length > 1 ? ', a elegir entre' : ''}`, clases };
      })
    : [{ titulo: null, clases: conNombre(plan.tiposClaseIds ?? []) }];
  return filas.every((f) => f.clases.length > 0) ? filas : [];
}

/** «Te quedan 1 de 2». Nunca negativo: si el estudio le apuntó una de más, se dice que no le quedan. */
export function textoQuedan(sesionesFila: number, usadas: number): string {
  const q = Math.max(0, sesionesFila - usadas);
  if (q === 0) return `Has usado tus ${sesionesFila}`;
  return q === 1 ? `Te queda 1 de ${sesionesFila}` : `Te quedan ${q} de ${sesionesFila}`;
}
