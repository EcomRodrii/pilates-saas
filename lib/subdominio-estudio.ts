// `<slug>.tentare.app` es la dirección corta de la app de un estudio: lleva a
// `www.tentare.app/portal/<slug>`. Es una redirección y no una reescritura a
// propósito: la sesión de la alumna, la app instalada y sus avisos van por
// origen, y así siguen en el de siempre (como el captcha y la vuelta del pago).
//
// Un subdominio solo funciona si además está dado de alta como dominio en
// Vercel (de ahí sale su certificado): el DNS comodín por sí solo no basta.
import { RESERVADAS, motivoSlugInvalido } from './slug.ts';

const ORIGEN_APP = 'https://www.tentare.app';

/** Nombres del dominio que no son de ningún estudio (web, panel, API, correo). */
const SUBDOMINIOS_PROPIOS = new Set([
  'docs', 'imports', 'mail', 'send', 'txt', 'autoconfig', 'autodiscover',
]);

/** A dónde manda esta petición, o `null` si el host no es el de un estudio. */
export function destinoDeSubdominio(hostname: string, pathname: string): string | null {
  const m = /^([a-z0-9-]+)\.tentare\.app$/.exec(hostname.toLowerCase().replace(/:\d+$/, ''));
  if (!m) return null;
  const slug = m[1];
  if (SUBDOMINIOS_PROPIOS.has(slug) || RESERVADAS.has(slug) || motivoSlugInvalido(slug)) return null;
  // Verificaciones de dominio y apps: se contestan en el propio host.
  if (pathname.startsWith('/.well-known/')) return null;

  if (pathname.startsWith('/portal/')) return `${ORIGEN_APP}${pathname}`;
  return `${ORIGEN_APP}/portal/${slug}${pathname === '/' ? '' : pathname}`;
}
