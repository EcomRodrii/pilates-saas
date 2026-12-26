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

/** Solo se redirigen lecturas: un POST (formularios, webhooks, acciones) se queda donde lo mandaron. */
export const esLectura = (metodo: string): boolean => metodo === 'GET' || metodo === 'HEAD';

/**
 * ¿Alguien abre esta dirección (una persona o un buscador)? No lo son las imágenes, un marco incrustado ni la navegación
 * interna de Next, que pide los datos con `fetch`: a esas, mandarlas a otro host las rompería. Quien no manda estas
 * cabeceras (buscadores, navegadores antiguos) cuenta como apertura.
 */
export function esAperturaDePagina(metodo: string, cabeceras: { get(nombre: string): string | null }): boolean {
  return esLectura(metodo) && ['navigate', null].includes(cabeceras.get('sec-fetch-mode')) && ['document', null].includes(cabeceras.get('sec-fetch-dest'));
}

// `dashboard` fue el panel e `imports` solo existe para aislar los temas importados, pero los dos sirven también la web
// entera. Lo que no es de la web (un tema, /api, la app del cliente, las reservas) se queda como está.
const HOST_DASHBOARD = 'dashboard.tentare.app';
const HOST_IMPORTS = 'imports.tentare.app';
const seccionesDeLaWeb = new Set([
  ...seccionesPublicas, ...PAGINAS.map((p) => seccionDe(p.path)).filter((s) => s !== 'network'), 'robots.txt', 'sitemap.xml', 'llms.txt',
]);
const esPanelOAcceso = (pathname: string) => debeRedirigirPanelAAdmin(new URL(urlDe('/')).hostname, pathname) || seccionDe(pathname) === 'manager';

/**
 * A qué host pertenece una página abierta en `dashboard` o `imports`: la web, a www. El panel y el acceso solo salen de
 * `imports`, donde nadie tiene sesión; en `dashboard` se quedan, porque la sesión se guarda por host y moverlos la cerraría.
 */
export function destinoDeHostConCopia(hostname: string, pathname: string): string | null {
  const host = sinPuerto(hostname);
  if (host !== HOST_DASHBOARD && host !== HOST_IMPORTS) return null;
  if (esPanelOAcceso(pathname)) return host === HOST_IMPORTS ? `https://${HOST_ADMIN}${pathname}` : null;
  return seccionesDeLaWeb.has(seccionDe(pathname)) ? urlDe(pathname) : null;
}

/** Lo privado que sirven admin y dashboard: no se indexa. Network no, porque sus páginas públicas llegan a admin desde www. */
export function esPrivado(hostname: string, pathname: string): boolean {
  const host = sinPuerto(hostname);
  return host === HOST_ADMIN ? seccionDe(pathname) !== 'network' : host === HOST_DASHBOARD && esPanelOAcceso(pathname);
}

/**
 * `docs.tentare.app` no tiene sitio propio: su única razón de ser es llevar al centro de ayuda.
 * Cualquier ruta acaba en `/ayuda` (la raíz y lo que no sea ayuda, a su portada; `/ayuda/...`, a ese mismo artículo).
 */
export function destinoDeDocs(hostname: string, pathname: string): string | null {
  if (sinPuerto(hostname) !== 'docs.tentare.app') return null;
  return urlDe(pathname === '/ayuda' || pathname.startsWith('/ayuda/') ? pathname : '/ayuda');
}
