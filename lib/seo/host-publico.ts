import { PAGINAS, urlDe } from './paginas.ts';

// Solo el catálogo comercial observado también en admin. No enrutar por un
// prefijo amplio: /api, acceso, Network y páginas de clientes conservan su flujo.
const comerciales = new Set(PAGINAS.filter((p) =>
  ['software', 'funcionalidades', 'soluciones', 'recursos'].includes(p.grupo)
  && !p.path.startsWith('/network')
  && p.path !== '/',
).map((p) => p.path));

/** Consolidar copias comerciales y documentos de rastreo del host del panel. */
export function destinoPublicoDesdeAdmin(hostname: string, pathname: string): string | null {
  if (hostname.toLowerCase().replace(/:\d+$/, '') !== 'admin.tentare.app') return null;
  if (!comerciales.has(pathname) && !['/robots.txt', '/sitemap.xml'].includes(pathname)) return null;
  return urlDe(pathname);
}
