// Dónde se puede publicar una reseña de Tentare. ÚNICA lista: la usan la invitación, la Ayuda, la
// ruta que apunta el clic y el panel interno.
//
// Un sitio solo está `activo` con un enlace COMPROBADO. Los que no, se quedan aquí con su
// `diagnostico` para que se vea en /interno por qué no salen: así nadie vuelve a buscarlo ni pega un
// enlace a ojo. Para activar uno: su enlace oficial, `estado: 'activo'` y la fecha.

export type IdPlataformaResena = 'g2' | 'capterra' | 'getapp' | 'softwareadvice' | 'trustpilot' | 'google';

export interface PlataformaResena {
  id: IdPlataformaResena;
  nombre: string;
  estado: 'activo' | 'oculto';
  /** Solo en las activas. */
  url: string | null;
  /** Dominio donde se ve la ficha: un recuento solo se admite con un enlace de aquí. */
  dominio: string | null;
  diagnostico: string;
}

export const PLATAFORMAS_RESENA: readonly PlataformaResena[] = [
  {
    id: 'g2', nombre: 'G2', estado: 'activo',
    // La página del producto y no un enlace directo al formulario: es el camino que documenta G2
    // (documentation.g2.com, «Writing a review on G2»); el del formulario no está documentado.
    url: 'https://www.g2.com/products/tentare/reviews',
    dominio: 'g2.com',
    diagnostico: 'Ficha reclamada. Abre la página de Tentare, donde está el botón de escribir reseña; G2 no documenta un enlace directo al formulario.',
  },
  {
    id: 'capterra', nombre: 'Capterra', estado: 'activo',
    url: 'https://reviews.capterra.com/products/new/05faa958-2aec-4e86-8f1f-e83a6c7f4a24/?utm_source=vp&utm_campaign=vendor_request',
    dominio: 'capterra.com',
    diagnostico: 'Enlace del portal de proveedor. Falta confirmar allí que no pertenece a una campaña con incentivo.',
  },
  {
    id: 'getapp', nombre: 'GetApp', estado: 'activo',
    url: 'https://reviews.getapp.com/products/new/05faa958-2aec-4e86-8f1f-e83a6c7f4a24/?lang=en',
    dominio: 'getapp.com',
    diagnostico: 'Enlace del portal de proveedor. Falta confirmar allí que no pertenece a una campaña con incentivo.',
  },
  {
    id: 'softwareadvice', nombre: 'Software Advice', estado: 'oculto', url: null, dominio: 'softwareadvice.com',
    diagnostico: 'Mismo grupo que Capterra. Falta copiar su enlace del portal de proveedor.',
  },
  {
    id: 'trustpilot', nombre: 'Trustpilot', estado: 'oculto', url: null, dominio: 'trustpilot.com',
    diagnostico: 'Sin comprobar que exista una ficha nuestra de tentare.app. Hay que entrar en business.trustpilot.com, verificarla y copiar de allí su enlace de invitación. El plan gratis permite 50 invitaciones al mes.',
  },
  {
    id: 'google', nombre: 'Google', estado: 'oculto', url: null, dominio: null,
    diagnostico: 'No procede: Google no admite fichas de negocios que solo atienden por internet.',
  },
];

export interface DestinoResena { id: IdPlataformaResena; nombre: string; url: string }

/** Los sitios que se enseñan, los mismos para todos. */
export function destinosActivos(lista: readonly PlataformaResena[] = PLATAFORMAS_RESENA): DestinoResena[] {
  return lista.flatMap(p => (p.estado === 'activo' && p.url ? [{ id: p.id, nombre: p.nombre, url: p.url }] : []));
}

/** ¿El enlace es de la web de esa plataforma? (`https`, su dominio o un subdominio.) */
export function evidenciaValida(id: string, url: string): boolean {
  const dominio = PLATAFORMAS_RESENA.find(p => p.id === id)?.dominio;
  if (!dominio || url.length > 500) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    // Capterra y compañía tienen un dominio por país (capterra.es, capterra.co.uk).
    const marca = dominio.split('.')[0];
    return u.hostname === dominio || u.hostname.endsWith(`.${dominio}`)
      || new RegExp(`^(www\\.)?${marca}\\.(es|co\\.uk|de|fr|it|pt|mx|com\\.es)$`).test(u.hostname);
  } catch { return false; }
}
