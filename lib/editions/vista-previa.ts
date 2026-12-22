// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions — la vista previa privada.
//
// Antes del lanzamiento, una edición solo la ve quien entra por el formulario privado:
//   <tu dominio>/api/editions/vista-previa?edicion=2027  (la clave TENTARE_EDITIONS_VISTA_PREVIA se envía por POST;
//   nunca va en la URL, donde quedaría en el historial, los registros y los Referer)
// La ruta comprueba la clave y deja una cookie FIRMADA (HMAC-SHA256 con la propia clave, httpOnly, 30 días). El proxy
// la verifica en cada petición a /editions. Sin la variable de entorno la vista previa no existe (cerrada por defecto),
// y cambiar la clave invalida todas las cookies emitidas.
//
// Solo Web Crypto: corre igual en el proxy, en las rutas y en los tests de Node.
// ─────────────────────────────────────────────────────────────────────────────

export const VARIABLE_CLAVE_VISTA_PREVIA = 'TENTARE_EDITIONS_VISTA_PREVIA';
export const COOKIE_VISTA_PREVIA = 'tentare_editions_vp';
/** Señal legible para el aviso de la página (`components/editions/aviso-vista-previa.tsx`). No da acceso a nada. */
export const COOKIE_AVISO_VISTA_PREVIA = 'tentare_editions_vp_aviso';
/** Una clave más corta no se acepta: el enlace es lo único que separa la edición del público. */
export const LONGITUD_MINIMA_CLAVE = 32;
export const DURACION_VISTA_PREVIA_MS = 30 * 24 * 60 * 60 * 1000;

const VERSION = 'v1';
const codificador = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** La clave configurada, o `null` si no hay vista previa (no existe o es demasiado corta). */
export function claveConfigurada(valor: string | undefined | null): string | null {
  const clave = (valor ?? '').trim();
  return clave.length >= LONGITUD_MINIMA_CLAVE ? clave : null;
}

async function hmac(clave: string, mensaje: string): Promise<string> {
  const llave = await crypto.subtle.importKey('raw', codificador.encode(clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(await crypto.subtle.sign('HMAC', llave, codificador.encode(mensaje)));
}

/** Compara dos cadenas en tiempo constante (sobre sus SHA-256, así tampoco importa la longitud). */
async function iguales(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', codificador.encode(a)), crypto.subtle.digest('SHA-256', codificador.encode(b))]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diferencia = 0;
  for (let i = 0; i < x.length; i++) diferencia |= x[i] ^ y[i];
  return diferencia === 0;
}

/** ¿La clave del enlace es la configurada? */
export async function claveCorrecta(dada: string | null | undefined, configurada: string | null): Promise<boolean> {
  if (!configurada || !dada) return false;
  return iguales(dada, configurada);
}

/** El valor de la cookie: `v1.<caduca-ms>.<firma>`. */
export async function firmarVistaPrevia(configurada: string, caducaMs: number): Promise<string> {
  const caduca = String(Math.floor(caducaMs));
  return `${VERSION}.${caduca}.${await hmac(configurada, `tentare-editions:${VERSION}:${caduca}`)}`;
}

export async function vistaPreviaValida(valor: string | null | undefined, configurada: string | null, ahora: number): Promise<boolean> {
  if (!configurada || !valor) return false;
  const [version, caduca, firma] = valor.split('.');
  if (version !== VERSION || !caduca || !firma || !/^\d+$/.test(caduca)) return false;
  if (Number(caduca) <= ahora) return false;
  return iguales(firma, await hmac(configurada, `tentare-editions:${VERSION}:${caduca}`));
}
