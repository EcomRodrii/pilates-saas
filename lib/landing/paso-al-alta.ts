// ─────────────────────────────────────────────────────────────────────────────
// De la web al alta: lo que se sabe de la visita viaja EN LA DIRECCIÓN.
//
// Desde que el alta vive en admin.tentare.app (lib/auth/admin-host.ts), la web
// (www) y el alta son dos orígenes, y `sessionStorage` es por origen: la
// etiqueta del botón (`CLAVE_ORIGEN_ALTA`), el asistente de IA que trajo la
// visita (`CLAVE_ORIGEN_IA`) y los `utm_*` se quedaban en www, así que
// `altas_estudio.llegada` salía vacía y `alta_estudio_iniciada` decía «directo».
//
// Al pulsar un enlace al alta se añaden a su dirección; al cargar
// /crear-estudio, las dos etiquetas se dejan en el `sessionStorage` de ESE
// origen, que es donde el alta las lee (y sobreviven a recargar y al código del
// correo). Solo etiquetas validadas: nada de la persona, sin cookies y sin
// guardar nada nuevo en la web.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizarLlegada } from '../alta/embudo.ts';
import { CLAVE_ORIGEN_ALTA } from './medicion.ts';
import { CLAVE_ORIGEN_IA, esMotorIA } from './origen-ia.ts';

export const PARAM_LLEGADA = 'desde';
export const PARAM_ORIGEN_IA = 'ia';

const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
const MAX_UTM = 100;

/** Solo los `utm_*` de una query, sin nada con pinta de correo. `''` si no hay. */
export function soloUtm(search: string): string {
  const entrada = new URLSearchParams(search);
  const salida = new URLSearchParams();
  for (const clave of UTM) {
    const valor = entrada.get(clave);
    if (valor && valor.length <= MAX_UTM && !valor.includes('@')) salida.set(clave, valor);
  }
  return salida.toString();
}

export interface OrigenDeLaVisita {
  llegada: string | null;
  origenIa: string | null;
  /** Una query (`utm_source=…`); solo se usan sus `utm_*`. */
  utm: string;
}

/** La dirección del enlace al alta (del mismo origen que `base`) con el origen de la visita. */
export function urlConOrigen(href: string, base: string, origen: OrigenDeLaVisita): string {
  const url = new URL(href, base);
  const llegada = normalizarLlegada(origen.llegada);
  if (llegada) url.searchParams.set(PARAM_LLEGADA, llegada);
  if (esMotorIA(origen.origenIa)) url.searchParams.set(PARAM_ORIGEN_IA, origen.origenIa);
  // Un `utm_*` que ya lleve el propio enlace manda sobre el de la visita.
  for (const [clave, valor] of new URLSearchParams(soloUtm(origen.utm))) {
    if (!url.searchParams.has(clave)) url.searchParams.set(clave, valor);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Lo que llegó en la dirección del alta, a donde el alta lo lee. Lo que no valga se ignora. */
export function recibirOrigen(search: string, almacen: Pick<Storage, 'setItem'>): void {
  const q = new URLSearchParams(search);
  const llegada = normalizarLlegada(q.get(PARAM_LLEGADA));
  if (llegada) almacen.setItem(CLAVE_ORIGEN_ALTA, llegada);
  const ia = q.get(PARAM_ORIGEN_IA);
  if (esMotorIA(ia)) almacen.setItem(CLAVE_ORIGEN_IA, ia);
}

/** ¿Un clic que el navegador resolvería cambiando ESTA pestaña? */
export function esClicEnLaMismaPestana(
  e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>,
  enlace: Pick<Element, 'getAttribute' | 'hasAttribute'>,
): boolean {
  const destino = enlace.getAttribute('target');
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented
    && (!destino || destino === '_self') && !enlace.hasAttribute('download');
}

// ── Lo que toca el navegador ────────────────────────────────────────────────

/** Los `utm_*` de la primera página de esta carga: en memoria, no en el dispositivo. */
let utmDeLaEntrada = '';

/**
 * Una vez al arrancar (instrumentation-client.ts), ANTES de la analítica: así
 * `registrarVisitaDesdeIA` ya encuentra la etiqueta y no cuenta la visita dos veces.
 */
export function arrancarPasoAlAlta(): void {
  if (typeof window === 'undefined') return;
  utmDeLaEntrada = soloUtm(window.location.search);
  if (window.location.pathname !== '/crear-estudio') return;
  try { recibirOrigen(window.location.search, window.sessionStorage); } catch { /* sin sessionStorage: alta sin origen */ }
}

/**
 * Desde el oyente de clics de la web, en fase de captura. Reescribe el `href`
 * (vale para pestaña nueva) y, en un clic normal, navega él: un `<Link>` de
 * Next usa su `href` de React, no el del DOM, y se retira si ve el
 * `preventDefault`. Es una carga completa, como ya lo era al cambiar de dominio.
 */
export function llevarOrigenAlAlta(e: MouseEvent, enlace: Element, llegada: string): void {
  const href = enlace.getAttribute('href');
  if (!href) return;
  let origenIa: string | null = null;
  try { origenIa = window.sessionStorage.getItem(CLAVE_ORIGEN_IA); } catch { /* sin sessionStorage */ }
  const destino = urlConOrigen(href, window.location.origin, {
    llegada,
    origenIa,
    utm: soloUtm(window.location.search) || utmDeLaEntrada,
  });
  enlace.setAttribute('href', destino);
  if (!esClicEnLaMismaPestana(e, enlace)) return;
  e.preventDefault();
  window.location.assign(destino);
}
