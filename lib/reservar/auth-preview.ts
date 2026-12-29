import { esVistaPreviaDelPanel, ESCRITURA_EN_VISTA_PREVIA } from './vista-previa-sin-escrituras.ts';

const sinAuthEnPreview = async () => { throw new TypeError(ESCRITURA_EN_VISTA_PREVIA); };
const marcosPreview = new WeakSet<object>();

/** Solo el iframe de Reservas marcado; no hereda la marca de otra navegación/ventana. */
export function enMarcoPreviewReservas(): boolean {
  if (typeof window === 'undefined' || window.self === window.top || !window.location.pathname.startsWith('/reservar/')) return false;
  if (esVistaPreviaDelPanel(window.location.search)) marcosPreview.add(window);
  // Las pestañas internas pueden reescribir la query sin salir de este iframe.
  return marcosPreview.has(window);
}

/** Opciones ANTES de crear AuthClient: el preview no adopta la sesión del navegador. */
export function opcionesAuthPreviewReservas() {
  if (!enMarcoPreviewReservas()) return {};
  // AuthClient usa su almacén en memoria cuando persistSession es false, incluso
  // si recibe el adaptador normal. Tampoco escucha cuentas de otras pestañas.
  return {
    storageKey: 'sb-portal-preview-sin-sesion',
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    fetch: sinAuthEnPreview,
  } as const;
}
