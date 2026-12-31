// A dónde se puede volver después de entrar. El destino llega por la URL (`?next=`) o por el `sessionStorage`, así que sin
// esta lista la pantalla de acceso sería un redirector abierto.

/** El enlace «confirma que eres tú» que manda el chat de WhatsApp: ruta propia, fuera de `/portal/<slug>`. */
const VINCULAR_WHATSAPP = /^\/whatsapp\/vincular\/[A-Za-z0-9_-]{86}$/;

export const esVincularWhatsapp = (ruta: string): boolean => VINCULAR_WHATSAPP.test(ruta);

/** `n` si es una ruta de ESTE estudio (`base` = `/portal/<slug>`) o el enlace del chat; si no, `base`. */
export function destinoPropio(n: string | null | undefined, base: string): string {
  return n && (n.startsWith(`${base}/`) || esVincularWhatsapp(n)) ? n : base;
}
