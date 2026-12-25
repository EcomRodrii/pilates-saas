import { PLANS } from '@/components/landing/data';
import { BASE_URL } from '@/lib/seo/paginas';
import { CONDICIONES_FOUNDING_PUBLICAS, TODO_MENOS_SEDES, precioMesWeb } from '@/lib/landing/founding-gratis';
import { ID_ORGANIZACION } from '@/components/OrganizationStructuredData';
import { imagenLd, imagenesDePagina } from '@/lib/seo/imagenes-web';

// UN solo nodo SoftwareApplication (`/#software`) para todo el sitio: lo pintan
// la home y /precios con ESTE mismo objeto. Antes cada una tenía el suyo con el
// mismo @id y datos distintos (el de /precios sin IVA, sin disponibilidad y con
// otro texto), y un buscador que lee las dos páginas ve una entidad que se
// contradice. Si cambia un plan, cambia en PLANS y aquí no hay nada que tocar.

/**
 * Las ofertas de schema.org de los tres planes. Cada plan con su periodo
 * (mensual, IVA incluido) y la página de precios: sin `unitCode`, una cifra no
 * dice si es al mes o para siempre, y los buscadores con IA citan justo eso.
 * Founding Studio es gratis desde el 15-oct-2026: precio 0, con sus límites en
 * la descripción (lib/landing/founding-gratis.ts).
 */
export function ofertasPlanesLd() {
  return PLANS.map((plan) => {
    const price = precioMesWeb(plan.id);
    return {
      '@type': 'Offer',
      name: plan.name,
      price,
      priceCurrency: 'EUR',
      description: plan.id === 'BASE' ? `${CONDICIONES_FOUNDING_PUBLICAS} En el nivel gratuito: ${TODO_MENOS_SEDES.toLowerCase()}.` : plan.desc,
      url: `${BASE_URL}/precios`,
      availability: 'https://schema.org/InStock',
      eligibleRegion: { '@type': 'Country', name: 'ES' },
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price,
        priceCurrency: 'EUR',
        valueAddedTaxIncluded: true,
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
      },
    };
  });
}

export function softwareApplicationLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': `${BASE_URL}/#software`,
    name: 'Tentare',
    applicationCategory: 'BusinessApplication',
    // Web (panel y app de la alumna desde el navegador) e iOS (la app Tentare en App Store). Android no: no hay app en Google Play.
    operatingSystem: 'Web, iOS',
    url: BASE_URL,
    publisher: { '@id': ID_ORGANIZACION },
    description:
      'Tentare es una plataforma española de gestión integral para centros y estudios boutique de Pilates (Reformer, Mat o suelo), yoga y barre. Centraliza las reservas online, las plazas fijas, las recuperaciones, las membresías y los bonos, los cobros recurrentes, la facturación, el equipo y la app con la que reservan los clientes.',
    inLanguage: 'es-ES',
    image: `${BASE_URL}/compartir/software-gestion-estudios-pilates-yoga-barre.jpg`,
    screenshot: imagenLd(imagenesDePagina('/')[0]),
    // Lo que el producto hace hoy, en las palabras de la página (nada congelado
    // ni «próximamente»; ver lib/frozen-features.ts).
    featureList: [
      'Reservas online por clase y por reformer, con lista de espera',
      'Plazas fijas semanales y recuperaciones según las reglas del estudio',
      'Bonos, cuotas mensuales y cobros con tarjeta con reintento, y remesa SEPA para el banco',
      'App con el nombre, el logo y los colores del estudio',
      'Facturas con numeración legal',
      'Calendario por salas',
      'Importación desde Excel y otros programas, con acta y botón de deshacer',
      'Asistente «Pregúntale a Tentare»: consulta datos y prepara clases, salas, eventos y citas con confirmación',
      'Varias sedes con un solo acceso y los datos separados',
      'Gestión de instructores, disponibilidad y sustituciones con tu visto bueno',
    ],
    keywords: 'programa para centros de Pilates, programa para centros de yoga, programa para estudios de barre, software de gestión para estudios de Pilates, yoga y barre',
    audience: { '@type': 'Audience', audienceType: 'Centros y estudios boutique de Pilates, yoga y barre' },

    // TODO: añadir `aggregateRating` ({ '@type': 'AggregateRating', ratingValue,
    // reviewCount }) en cuanto haya reseñas reales del SOFTWARE Tentare
    // (p. ej. G2/Capterra, o un módulo de testimonios propio) — nunca un valor
    // inventado, Google Rich Results lo penaliza. `lib/inngest/valoraciones.ts`
    // es un sistema distinto: valora las CLASES de cada estudio, no el producto.
    offers: ofertasPlanesLd(),
  };
}
