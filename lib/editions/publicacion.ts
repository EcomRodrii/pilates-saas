// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions — cuándo una edición está publicada.
//
// Dos llaves, y hacen falta las dos (decisión del fundador, 21-dic-2026: «activarla en la fecha prevista únicamente
// después de mi aprobación»):
//   1. La FECHA: el instante de `lanzamiento` del registro ha pasado (se compara en milisegundos, sin zonas de por medio).
//   2. La APROBACIÓN: el slug está en la variable de entorno `TENTARE_EDITIONS_APROBADAS` (lista separada por comas).
//      Quitarlo es el interruptor de emergencia: la edición vuelve a estar cerrada en cuanto Vercel sirve un despliegue
//      con la variable nueva.
// Las ediciones sin fecha (`lanzamiento: null`, Invierno 26) son anteriores a la puerta y están siempre publicadas.
//
// Puro y sin dependencias: lo usan el proxy (cada petición), el sitemap y el archivo.
// ─────────────────────────────────────────────────────────────────────────────

import { EDICIONES, RUTA_ARCHIVO, type EdicionRegistrada } from './registro.ts';

export const VARIABLE_APROBADAS = 'TENTARE_EDITIONS_APROBADAS';

export type EstadoEdicion =
  /** Visible para todo el mundo. */
  | 'publicada'
  /** Aprobada; se abre sola al llegar la fecha. */
  | 'programada'
  /** Llegue o no la fecha, sin aprobación no se abre. */
  | 'sin-aprobar';

/** Slugs aprobados a partir del valor crudo de la variable (`'2027, verano-27'`). */
export function aprobadasDe(valor: string | undefined | null): Set<string> {
  return new Set((valor ?? '').split(',').map((s) => s.trim()).filter(Boolean));
}

export function estadoEdicion(e: Pick<EdicionRegistrada, 'slug' | 'lanzamiento'>, ahora: number, aprobadas: Set<string>): EstadoEdicion {
  if (e.lanzamiento === null) return 'publicada';
  if (!aprobadas.has(e.slug)) return 'sin-aprobar';
  const instante = Date.parse(e.lanzamiento);
  // Una fecha que no se entiende NUNCA abre la edición: mejor cerrada que publicada antes de tiempo.
  if (Number.isNaN(instante)) return 'sin-aprobar';
  return ahora >= instante ? 'publicada' : 'programada';
}

export function estaPublicada(e: Pick<EdicionRegistrada, 'slug' | 'lanzamiento'>, ahora: number, aprobadas: Set<string>): boolean {
  return estadoEdicion(e, ahora, aprobadas) === 'publicada';
}

/** Ediciones publicadas, la más reciente primero. */
export function edicionesPublicadas(ahora: number, aprobadas: Set<string>, lista: readonly EdicionRegistrada[] = EDICIONES): EdicionRegistrada[] {
  return lista.filter((e) => estaPublicada(e, ahora, aprobadas));
}

/**
 * El archivo /editions se estrena con la primera edición que pasa por la puerta (la de 2027): antes de eso no hay una
 * colección que enseñar, y abrirlo adelantaría el nombre de la edición que viene.
 */
export function archivoPublicado(ahora: number, aprobadas: Set<string>, lista: readonly EdicionRegistrada[] = EDICIONES): boolean {
  return lista.some((e) => e.lanzamiento !== null && estaPublicada(e, ahora, aprobadas));
}

export type RutaGestionada =
  | { tipo: 'archivo' }
  | { tipo: 'edicion'; edicion: EdicionRegistrada };

/**
 * ¿Esta ruta la guarda la puerta? `/editions` (el archivo) y `/editions/<slug>[/…]` de una edición con fecha. Una ruta
 * bajo /editions que no es de ninguna edición registrada también se guarda (como archivo): no hay nada que enseñar ahí
 * y así una edición futura no queda abierta por error mientras se añade al registro.
 */
export function rutaGestionada(pathname: string, lista: readonly EdicionRegistrada[] = EDICIONES): RutaGestionada | null {
  const limpia = pathname.replace(/\/+$/, '') || '/';
  if (limpia !== RUTA_ARCHIVO && !limpia.startsWith(`${RUTA_ARCHIVO}/`)) return null;
  const edicion = lista.find((e) => e.lanzamiento !== null && (limpia === e.ruta || limpia.startsWith(`${e.ruta}/`)));
  return edicion ? { tipo: 'edicion', edicion } : { tipo: 'archivo' };
}

/** ¿Puede verla cualquiera ahora mismo? (sin contar la vista previa privada). */
export function rutaPublica(ruta: RutaGestionada, ahora: number, aprobadas: Set<string>, lista: readonly EdicionRegistrada[] = EDICIONES): boolean {
  return ruta.tipo === 'archivo' ? archivoPublicado(ahora, aprobadas, lista) : estaPublicada(ruta.edicion, ahora, aprobadas);
}

/**
 * ¿Se puede enlazar esta ruta? Todo lo que la puerta no guarda, y las ediciones solo cuando ya las ve cualquiera. La usan
 * el sitemap y el pie de la web: así, al aprobar o retirar una edición, sus enlaces entran o salen con ella.
 */
export function enlazable(pathname: string, ahora: number, aprobadas: Set<string>): boolean {
  const ruta = rutaGestionada(pathname);
  return !ruta || rutaPublica(ruta, ahora, aprobadas);
}
