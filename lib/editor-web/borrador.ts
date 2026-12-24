// El estado del editor de la página de reservas: lo que se está editando, sus
// deshacer/rehacer y el mensaje con el que viaja a la vista previa.
// Puro y sin `@/`: lo ejecuta `node --test`.

import type { BloqueHome } from '../portal-home-bloques.ts';

/** Editor → iframe: lo que hay que pintar encima de lo publicado. */
export const MENSAJE_BORRADOR = 'tentare-editor-reservar';
/** Iframe → editor: ya escucho. */
export const MENSAJE_LISTO = 'tentare-editor-listo';

export const CLAVES_TEXTO = [
  'reservarTitular', 'reservarSubtitulo', 'reservarCta', 'reservarSobreTitulo', 'reservarSobreTexto',
  'reservarComoFunciona', 'reservarVacioTitulo', 'reservarVacioTexto', 'reservarConfirmacion',
  'reservarListaEspera', 'reservarAyuda',
] as const;
export type ClaveTexto = (typeof CLAVES_TEXTO)[number];

export const CLAVES_PRESENTACION = [
  'reservarLogoHorizontal', 'reservarFotoAncha', 'reservarSinDescripcion',
  'reservarSinInstructor', 'reservarFiltroDesplegable',
] as const;
export type ClavePresentacion = (typeof CLAVES_PRESENTACION)[number];

export type Redes = { instagram: string; facebook: string; tiktok: string; whatsapp: string };

export type AjustesPagina = Record<ClaveTexto, string> & Record<ClavePresentacion, boolean> & { redesSociales: Redes };

export interface Documento {
  bloques: BloqueHome[];
  ajustes: AjustesPagina;
}

/** Los ajustes de la página sacados del tema publicado, sin huecos. */
export function ajustesDe(tema: object): AjustesPagina {
  const t = tema as Record<string, unknown>;
  const redes = (t.redesSociales ?? {}) as Partial<Redes>;
  return {
    ...(Object.fromEntries(CLAVES_TEXTO.map((k) => [k, typeof t[k] === 'string' ? t[k] : ''])) as Record<ClaveTexto, string>),
    ...(Object.fromEntries(CLAVES_PRESENTACION.map((k) => [k, t[k] === true])) as Record<ClavePresentacion, boolean>),
    redesSociales: {
      instagram: redes.instagram ?? '', facebook: redes.facebook ?? '',
      tiktok: redes.tiktok ?? '', whatsapp: redes.whatsapp ?? '',
    },
  };
}

/** Solo lo que ha cambiado: es lo único que se publica. */
export function ajustesCambiados(antes: AjustesPagina, ahora: AjustesPagina): Partial<AjustesPagina> {
  return Object.fromEntries(
    Object.entries(ahora).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antes[k as keyof AjustesPagina])),
  ) as Partial<AjustesPagina>;
}

/**
 * Mueve `id` al sitio de `sobre`. Los anclados no se mueven ni ceden el suyo.
 */
export function mover(bloques: BloqueHome[], id: string, sobre: string, anclado: (b: BloqueHome) => boolean): BloqueHome[] {
  const de = bloques.findIndex((b) => b.id === id);
  const a = bloques.findIndex((b) => b.id === sobre);
  if (de < 0 || a < 0 || de === a || anclado(bloques[de]!) || anclado(bloques[a]!)) return bloques;
  const copia = [...bloques];
  const [pieza] = copia.splice(de, 1);
  copia.splice(a, 0, pieza!);
  return copia;
}

export interface Historial<T> {
  pasado: T[];
  presente: T;
  futuro: T[];
  /** El campo del último paso: escribir un título entero es UN paso. */
  clave?: string;
}

const MAX_PASOS = 50;

export function crearHistorial<T>(presente: T): Historial<T> {
  return { pasado: [], presente, futuro: [] };
}

export function registrar<T>(h: Historial<T>, presente: T, clave?: string): Historial<T> {
  if (clave && clave === h.clave) return { ...h, presente, futuro: [] };
  return { pasado: [...h.pasado, h.presente].slice(-MAX_PASOS), presente, futuro: [], clave };
}

export function deshacer<T>(h: Historial<T>): Historial<T> {
  const anterior = h.pasado.at(-1);
  if (anterior === undefined) return h;
  return { pasado: h.pasado.slice(0, -1), presente: anterior, futuro: [h.presente, ...h.futuro] };
}

export function rehacer<T>(h: Historial<T>): Historial<T> {
  const [siguiente, ...resto] = h.futuro;
  if (siguiente === undefined) return h;
  return { pasado: [...h.pasado, h.presente], presente: siguiente, futuro: resto };
}
