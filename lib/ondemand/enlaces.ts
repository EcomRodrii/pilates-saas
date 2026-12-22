// Enlaces de las clases online. Los vídeos viven en YouTube (coste cero): aquí solo se guarda su identificador,
// y el reproductor se monta siempre en youtube-nocookie.com. Un enlace que no se reconoce con seguridad se rechaza.

const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const HOSTS_YOUTUBE = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

function urlHttps(texto: string): URL | null {
  try {
    const url = new URL(texto.trim());
    // Sin usuario ni puerto: `https://youtube.com@otro.sitio` no es YouTube.
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

/** El identificador de un enlace de YouTube (`watch?v=`, `youtu.be`, `shorts`, `live`, `embed`), o null. */
export function idDeYouTube(texto: string): string | null {
  const url = urlHttps(texto);
  if (!url) return null;
  const partes = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (url.hostname === 'youtu.be') id = partes[0];
  else if (HOSTS_YOUTUBE.has(url.hostname)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else if (partes[0] === 'shorts' || partes[0] === 'live' || partes[0] === 'embed') id = partes[1];
  }
  return id && ID_YOUTUBE.test(id) ? id : null;
}

export function urlReproductor(youtubeId: string): string | null {
  return ID_YOUTUBE.test(youtubeId) ? `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&playsinline=1` : null;
}

export type Directo =
  | { proveedor: 'youtube'; url: string; youtubeId: string }
  | { proveedor: 'meet' | 'zoom'; url: string };

/** Un enlace de clase en directo: YouTube Live (se ve dentro), Google Meet o Zoom (se abren fuera). */
export function leerEnlaceDirecto(texto: string): Directo | null {
  const url = urlHttps(texto);
  if (!url) return null;
  const youtubeId = idDeYouTube(texto);
  if (youtubeId) return { proveedor: 'youtube', url: url.toString(), youtubeId };
  if (url.hostname === 'meet.google.com' && url.pathname.length > 1) return { proveedor: 'meet', url: url.toString() };
  if ((url.hostname === 'zoom.us' || url.hostname.endsWith('.zoom.us')) && url.pathname.length > 1) return { proveedor: 'zoom', url: url.toString() };
  return null;
}
