import { haElegidoColor } from './student/tema.ts';
// Publicar CAMPOS SUELTOS del tema —el color, el favicon— sin publicar el
// borrador entero.
//
// Configuración › Marca guarda al momento, pero publicar solo sabía copiar TODO
// el borrador a lo publicado, y ese borrador puede llevar cambios a medias del
// editor del portal (en mantenimiento). De ahí dos bugs:
//   · el favicon se quedaba en el borrador y no llegaba nunca a publicarse;
//   · guardar el color reescribía el borrador entero desde lo publicado, y el
//     favicon pendiente desaparecía.
// Aquí se publica lo que se ha tocado, encima de lo publicado, y se deja ese
// mismo cambio en el borrador sin tocar nada más de él.
//
// Pura y sin imports de runtime (el de tipos se borra al compilar): la ejecuta
// `node --test` directamente.

import type { AppAlumna } from './theme-schema.ts';
import type { BannerApp } from './banner-app.ts';

/** Lo que se puede publicar suelto, sin el borrador: el color y el favicon (Marca), la apariencia de la app y la presentación de la página de reservas (Mi web). */
export const CAMPOS_PUBLICABLES = [
  'primary', 'secondary', 'faviconUrl', 'appAlumna', 'appBanner',
  'reservarLogoHorizontal', 'reservarFotoAncha', 'reservarSinDescripcion',
  'reservarSinInstructor', 'reservarFiltroDesplegable',
  // Los textos y redes de la página de reservas (editor de la página).
  'reservarTitular', 'reservarSubtitulo', 'reservarCta', 'reservarSobreTitulo', 'reservarSobreTexto',
  'reservarComoFunciona', 'reservarVacioTitulo', 'reservarVacioTexto', 'reservarConfirmacion',
  'reservarListaEspera', 'reservarAyuda', 'redesSociales',
  'seoTitulo', 'seoDescripcion', 'seoImagenUrl',
] as const;

export type CamposPublicables = Partial<{
  primary: string; secondary: string; faviconUrl: string | null; appAlumna: AppAlumna; appBanner: BannerApp;
  reservarLogoHorizontal: boolean; reservarFotoAncha: boolean; reservarSinDescripcion: boolean;
  reservarSinInstructor: boolean; reservarFiltroDesplegable: boolean;
  reservarTitular: string; reservarSubtitulo: string; reservarCta: string; reservarSobreTitulo: string;
  reservarSobreTexto: string; reservarComoFunciona: string; reservarVacioTitulo: string;
  reservarVacioTexto: string; reservarConfirmacion: string; reservarListaEspera: string; reservarAyuda: string;
  redesSociales: { instagram: string; facebook: string; tiktok: string; whatsapp: string };
  seoTitulo: string; seoDescripcion: string; seoImagenUrl: string | null;
}>;

export const MENSAJE_PESTANA_ANTIGUA =
  'Esta pestaña es de una versión anterior y cambiaría el color de botón que ya elegiste. No se ha guardado nada: recarga la página y vuelve a hacer el cambio.';

/**
 * La apariencia que manda un editor que NO conoce `botonContraste` (una pestaña abierta antes del despliegue), contra lo
 * publicado. Sin una elección «tal cual» guardada no hay nada que proteger. Con ella: si el botón no cambia, se conserva
 * la señal que la pestaña omite; si cambia, `null` = no se publica.
 *
 * ⚠️ Un botón propio guardado SIN la señal (anterior a este campo) se sigue pintando corregido y no se migra: en lo
 * guardado nada distingue «quería ese tono exacto» de «aceptó el ajuste» que el editor le anunciaba.
 */
export function conservarBotonElegido<T extends AppAlumna | undefined>(publicada: AppAlumna | undefined, enviada: T): T | AppAlumna | null {
  // La misma pestaña antigua tampoco conoce `acentoContraste`: con el mismo color de detalles, se conserva.
  const conDetalles: T | AppAlumna = publicada?.acentoContraste === 'texto' && enviada && enviada.acento?.toLowerCase() === publicada.acento?.toLowerCase()
    ? { ...(enviada as AppAlumna), acentoContraste: 'texto' } : enviada;
  if (publicada?.boton !== 'propio' || publicada.botonContraste !== 'texto' || enviada?.botonContraste === 'texto') return conDetalles;
  const mismoBoton = enviada?.boton === 'propio' && enviada.botonColor?.toLowerCase() === publicada.botonColor?.toLowerCase();
  return mismoBoton ? { ...(conDetalles as AppAlumna), botonContraste: 'texto' } : null;
}

/**
 * Lo publicado y el borrador con SOLO `campos` cambiados. Lo que el borrador
 * tuviera de más (un favicon pendiente, cambios del editor) sigue en él y no
 * sale a lo publicado.
 */
export function fusionarCampos<T extends object>(
  publicado: T,
  borrador: T,
  campos: Partial<T>,
): { publicado: T; borrador: T } {
  return { publicado: { ...publicado, ...campos }, borrador: { ...borrador, ...campos } };
}

/**
 * Lo validado, pero SOLO con las claves que venían en el cuerpo.
 *
 * ⚠️ Zod 4 aplica los `.default()` también dentro de `.partial()`: validar
 * `{ primary, secondary }` con el esquema del tema devuelve además
 * `faviconUrl: null` y el resto de valores de fábrica. Así, publicar solo los
 * colores QUITABA el favicon, y un borrador parcial devolvía a su valor por
 * defecto todo lo que no traía.
 */
export function soloLoEnviado<T extends object>(crudo: unknown, validado: T): Partial<T> {
  if (!crudo || typeof crudo !== 'object') return {};
  return Object.fromEntries(
    Object.entries(validado).filter(([clave]) => Object.prototype.hasOwnProperty.call(crudo, clave)),
  ) as Partial<T>;
}

/**
 * El `actualizado_en` que se escribe al guardar el tema. Es también la VERSIÓN
 * con la que `lib/theme-data.ts` comprueba que nadie ha escrito entre su lectura
 * y su escritura, así que tiene que salir ESTRICTAMENTE mayor que la leída
 * aunque el reloj de esta instancia vaya por detrás del de la que escribió
 * antes: si saliera igual, la escritura de otra pestaña pasaría la comprobación
 * y volvería a perderse en silencio. Postgres guarda microsegundos; el
 * milisegundo siguiente sigue siendo mayor.
 */
export function siguienteVersionTheme(anterior: string | null, ahora: number = Date.now()): string {
  const previa = anterior ? Date.parse(anterior) : NaN;
  return new Date(Number.isNaN(previa) ? ahora : Math.max(ahora, previa + 1)).toISOString();
}

/**
 * Marca de servidor que activa la apariencia elegida en la app nueva (`appAlumnaServidor`). Solo la pone la acción
 * explícita de publicar la apariencia: publicar el borrador entero, o `appAlumna` suelto. Marca (color) y el estilo
 * de los widgets no la ponen ni la quitan.
 */
export function conSenalDeApariencia<T extends object>(cambios: T, publicaApariencia: boolean): T & { appAlumnaServidor?: 1 } {
  return publicaApariencia ? { ...cambios, appAlumnaServidor: 1 } : cambios;
}

/** ¿Pinta la app nueva lo que el estudio eligió en «Apariencia»? Solo si lo publicó con esta versión. */
export const aparienciaAplicada = (tema: { appAlumnaServidor?: unknown }): boolean => tema.appAlumnaServidor === 1;

/** Desde aquí se exige la señal. Un estudio creado después nunca tuvo el diseño anterior que la señal protege. */
const CORTE_APARIENCIA = Date.parse('2026-12-21T00:00:00+01:00');

/**
 * El tema PUBLICADO tal como se pinta: a un estudio creado desde el corte se le da la señal al leer, sin escribir nada.
 * A los anteriores no: una publicación suya sin señal (favicon, estilo del widget) no distingue un color que pidió ver
 * de uno heredado.
 */
export function conAparienciaRecuperada<T extends { appAlumnaServidor?: 1 }>(publicado: T, creadoEn: string | null | undefined): T {
  if (publicado.appAlumnaServidor === 1 || !creadoEn || !(Date.parse(creadoEn) >= CORTE_APARIENCIA)) return publicado;
  return { ...publicado, appAlumnaServidor: 1 };
}

/**
 * La vista previa de «Tu app» pinta siempre lo elegido; la app, solo con la señal de arriba. Sin ella, publicar desde
 * «Tu app» tiene que mandar `appAlumna` aunque solo cambie el color (o nada): si no, se ve en la vista previa y no en la app.
 */
export function activacionPendiente(tema: { appAlumnaServidor?: unknown; appAlumna?: unknown; primary?: string | null }): boolean {
  return !aparienciaAplicada(tema) && (haElegidoColor(tema.primary) || !!tema.appAlumna);
}

/**
 * ¿Es el favicon subido al path de BORRADOR de este estudio
 * (`favicon-borrador-<studioId>`)? Solo entonces hay que copiar el archivo al
 * path publicado. Un enlace pegado, o el favicon ya publicado, se publica tal
 * cual: copiar el borrador en su lugar sacaría un archivo viejo.
 */
export function esFaviconDeBorrador(url: string, studioId: string): boolean {
  try {
    return new URL(url).pathname.endsWith(`/favicon-borrador-${studioId}`);
  } catch {
    return false;
  }
}
