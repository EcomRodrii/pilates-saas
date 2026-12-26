import { debeRedirigirPanelAAdmin } from '../auth/admin-host.ts';
import { PAGINAS, urlDe } from './paginas.ts';

const HOST_ADMIN = 'admin.tentare.app';
const sinPuerto = (hostname: string) => hostname.toLowerCase().replace(/:\d+$/, '');
const seccionDe = (pathname: string) => pathname.split('/')[1] ?? '';

// Solo el catálogo comercial observado también en admin. No enrutar por un
// prefijo amplio: /api, acceso, Network y páginas de clientes conservan su flujo.
const comerciales = new Set(PAGINAS.filter((p) =>
  ['software', 'funcionalidades', 'soluciones', 'recursos'].includes(p.grupo)
  && !p.path.startsWith('/network')
  && p.path !== '/',
).map((p) => p.path));

/** Consolidar copias comerciales y documentos de rastreo del host del panel. */
export function destinoPublicoDesdeAdmin(hostname: string, pathname: string): string | null {
  if (sinPuerto(hostname) !== HOST_ADMIN) return null;
  if (!comerciales.has(pathname) && !['/robots.txt', '/sitemap.xml'].includes(pathname)) return null;
  return urlDe(pathname);
}

// Las demás secciones públicas (ayuda, blog, legales, ediciones y fichas de estudio). El panel las enlaza y las abre por
// dentro, así que solo se consolidan cuando alguien las abre como página (`esAperturaDePagina`). Salen del registro para
// que una sección nueva no se quede con su copia en admin; Network no: sus rutas interiores viven en admin.
const seccionesPublicas = new Set([
  'estudios',
  ...PAGINAS.filter((p) => ['legal', 'blog', 'ayuda'].includes(p.grupo) && !p.path.startsWith('/network')).map((p) => seccionDe(p.path)),
]);

/** La misma dirección en www de una sección pública abierta en admin. /reservar no: hay widgets pegados con ese host. */
export function destinoDeSeccionPublica(hostname: string, pathname: string): string | null {
  return sinPuerto(hostname) === HOST_ADMIN && seccionesPublicas.has(seccionDe(pathname)) ? urlDe(pathname) : null;
}

/**
 * ¿Alguien abre esta dirección (una persona o un buscador)? No lo son las imágenes, un marco incrustado ni la navegación
 * interna de Next, que pide los datos con `fetch`: a esas, mandarlas a otro host las rompería. Quien no manda estas
 * cabeceras (buscadores, navegadores antiguos) cuenta como apertura.
 */
export function esAperturaDePagina(cabeceras: { get(nombre: string): string | null }): boolean {
  return ['navigate', null].includes(cabeceras.get('sec-fetch-mode')) && ['document', null].includes(cabeceras.get('sec-fetch-dest'));
}

/** Lo que sigue sirviendo admin es privado: no se indexa. Network sí, porque sus páginas públicas llegan ahí desde www. */
export function esPrivadoEnAdmin(hostname: string, pathname: string): boolean {
  return sinPuerto(hostname) === HOST_ADMIN && seccionDe(pathname) !== 'network';
}

// `dashboard` fue el panel e `imports` solo existe para aislar los temas importados, pero los dos servían la web y el
// acceso enteros. Lo que no es de la web ni del panel (un tema, /api) se queda como está.
const HOSTS_CON_COPIA = new Set(['dashboard.tentare.app', 'imports.tentare.app']);
const seccionesDeLaWeb = new Set([
  ...seccionesPublicas, ...PAGINAS.map((p) => seccionDe(p.path)),
  'app', 'portal', 'i', 'demo', 'empieza', 'robots.txt', 'sitemap.xml', 'llms.txt',
]);

/** A qué host pertenece de verdad una página abierta en `dashboard` o `imports`: admin el panel, www la web. */
export function destinoDeHostConCopia(hostname: string, pathname: string): string | null {
  if (!HOSTS_CON_COPIA.has(sinPuerto(hostname))) return null;
  const deWww = urlDe(pathname);
  if (debeRedirigirPanelAAdmin(new URL(deWww).hostname, pathname) || seccionDe(pathname) === 'manager') return `https://${HOST_ADMIN}${pathname}`;
  return seccionesDeLaWeb.has(seccionDe(pathname)) ? deWww : null;
}

/**
 * `docs.tentare.app` no tiene sitio propio: su única razón de ser es llevar al centro de ayuda.
 * Cualquier ruta acaba en `/ayuda` (la raíz y lo que no sea ayuda, a su portada; `/ayuda/...`, a ese mismo artículo).
 */
export function destinoDeDocs(hostname: string, pathname: string): string | null {
  if (sinPuerto(hostname) !== 'docs.tentare.app') return null;
  return urlDe(pathname === '/ayuda' || pathname.startsWith('/ayuda/') ? pathname : '/ayuda');
}
