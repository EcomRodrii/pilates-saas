// ─────────────────────────────────────────────────────────────────────────────
// Registro de las guías de /recursos — FUENTE ÚNICA de lo que es de cada guía.
//
// De aquí salen: la guía destacada y las tarjetas del listado (lib/recursos/
// tarjetas.ts, que las junta con los artículos de datos), las fechas y la sección del JSON-LD BlogPosting de
// cada guía (lib/recursos/schema.ts), su Open Graph de artículo y las entradas
// de /recursos/* del registro SEO (lib/seo/paginas.ts → sitemap). Sus fotos
// están en lib/recursos/imagenes.ts.
//
// ⚠️ Antes las fechas vivían en tres sitios que ya no cuadraban: la prop
// `datePublished` de cada page.tsx (el JSON-LD), la lista del registro SEO (el
// sitemap) y el texto de cada tarjeta («7 min · jul 2026»), más un «Actualizado
// jul 2026» fijo en la cabecera de TODAS las guías, también las de agosto.
// Ahora solo se escriben aquí; `lib/recursos/guias.test.ts` falla si una
// page.tsx vuelve a escribir una fecha a mano.
//
// Sin alias `@/` ni extensiones implícitas: lo leen `node --test` y los
// scripts, y ninguno de los dos los resuelve.
// ─────────────────────────────────────────────────────────────────────────────

export type CategoriaRecursos = 'abrir' | 'sustituciones' | 'rentabilidad' | 'operacion' | 'espana' | 'software';

/** Filtros del listado, en su orden. */
export const CATEGORIAS_RECURSOS: { key: CategoriaRecursos; label: string }[] = [
  { key: 'abrir', label: 'Abrir un estudio' },
  { key: 'sustituciones', label: 'Sustituciones y equipo' },
  { key: 'rentabilidad', label: 'Rentabilidad' },
  { key: 'operacion', label: 'Operación' },
  { key: 'espana', label: 'España y fiscalidad' },
  { key: 'software', label: 'Elegir software' },
];

export interface Guia {
  slug: string;
  /** Título de la tarjeta del listado (y la etiqueta del registro SEO). */
  titulo: string;
  /**
   * `<title>` y descripción de la página, para el registro SEO (lib/seo/paginas.ts)
   * y para el propio page.tsx, que los LEE de ahí (fase 3 de la web, 20-oct-2026).
   * Antes cada page.tsx escribía los suyos y el registro (sitemap, llms.txt,
   * migas) tenía otros: el título de la tarjeta y una descripción genérica.
   */
  tituloSeo: string;
  descripcionSeo: string;
  /** Texto de la tarjeta del listado. */
  resumen: string;
  /** Filtro del listado. */
  categoria: CategoriaRecursos;
  /** La categoría que enseña la cabecera de la guía; es su `articleSection`. */
  seccion: string;
  /** Minutos de lectura (lo que dice la cabecera de la guía). */
  lectura: number;
  /** AAAA-MM-DD. */
  publicado: string;
  /** AAAA-MM-DD, solo si el contenido se revisó después de publicarlo. */
  actualizado?: string;
  /** Lo que se enseña en «Sigue leyendo», en orden: otras guías y páginas de producto. */
  relacionadas: string[];
}

/** En el orden del registro SEO (y del sitemap). El del listado está en tarjetas.ts. */
export const GUIAS: Guia[] = [
  {
    slug: 'facturacion-electronica-verifactu',
    titulo: 'Facturación electrónica para estudios en España',
    // Sin «| Tentare»: con la marca pasaría de 64 caracteres y el buscador lo cortaría.
    tituloSeo: 'Veri*Factu para estudios de Pilates: qué cambia en 2026',
    descripcionSeo: 'Veri*Factu en tu estudio de Pilates: si es una sociedad, el programa debe estar adaptado antes del 1 de enero de 2027; si eres autónoma, antes del 1 de julio.',
    resumen: 'Qué cambia con Veri*factu, cuándo es obligatorio y qué tiene que hacer tu programa de facturación.',
    categoria: 'espana',
    seccion: 'España y fiscalidad',
    lectura: 7,
    publicado: '2026-07-01',
    actualizado: '2026-09-25',
    relacionadas: ['/recursos/iva-clases-de-pilates', '/recursos/cubrir-baja-instructora', '/funcionalidades/facturacion'],
  },
  {
    slug: 'estudios-pilates-de-exito',
    titulo: 'Qué puedes aprender de los estudios de pilates que más crecen',
    tituloSeo: 'Estudios de pilates de éxito: 4 lecciones | Tentare',
    descripcionSeo: 'Datos reales de Club Pilates, SLT y el mercado español: qué hacen distinto los estudios de pilates que más crecen y qué puede copiar un estudio pequeño.',
    resumen: 'Datos reales de Club Pilates, SLT y el mercado español (Eversports, Statista): qué hacen distinto — y qué puedes copiar mañana.',
    categoria: 'rentabilidad',
    seccion: 'Rentabilidad',
    lectura: 9,
    publicado: '2026-08-06',
    relacionadas: ['/recursos/cubrir-baja-instructora', '/recursos/precios-reformer-mat'],
  },
  {
    slug: 'checklist-elegir-software-estudio',
    titulo: 'Checklist: cómo elegir el software de tu estudio',
    tituloSeo: 'Elegir software para un estudio de yoga o pilates | Tentare',
    descripcionSeo: 'Checklist para elegir el software de un estudio de yoga o pilates: 10 criterios, las preguntas de la demo y las señales de alarma antes de firmar.',
    resumen: 'Lo que dicen miles de reseñas en Capterra y G2 — y las preguntas exactas para la demo.',
    categoria: 'software',
    seccion: 'Elegir software',
    lectura: 8,
    publicado: '2026-08-06',
    actualizado: '2026-10-07',
    relacionadas: ['/recursos/mejor-software-para-estudios-de-pilates', '/recursos/cubrir-baja-instructora', '/precios', '/soluciones/cambiar-de-software'],
  },
  {
    slug: 'reservas-en-tu-web',
    titulo: 'Por qué mandar al cliente a otra web te cuesta reservas',
    tituloSeo: 'Reservas en tu web: widget, plugin o API | Tentare',
    descripcionSeo: 'Cuando el cliente sale de tu web para reservar, casi siempre no vuelve. Qué pierdes con la redirección y qué opciones hay: widget, plugin de WordPress o API.',
    resumen: 'El cliente que sale de tu web para reservar, casi siempre no vuelve. Qué se pierde y qué opciones tienes: widget, plugin o API.',
    categoria: 'software',
    seccion: 'Software y web',
    lectura: 9,
    publicado: '2026-08-18',
    actualizado: '2026-12-26',
    relacionadas: ['/recursos/widget-vs-iframe-reservas-pilates', '/comparativa/tentare-vs-glofox'],
  },
  {
    slug: 'widget-vs-iframe-reservas-pilates',
    titulo: 'Cómo instalar reservas en tu web: WordPress, Wix y Squarespace paso a paso',
    tituloSeo: 'Instalar reservas en WordPress, Wix y Squarespace | Tentare',
    descripcionSeo: 'Cómo instalar reservas online en tu web en WordPress, Wix y Squarespace: redirección, iframe o widget, qué configurar después y el checklist antes de publicar.',
    resumen: 'Redirección, iframe o widget: cómo instalar cada uno en WordPress, Wix o Squarespace, qué configurar después y el checklist antes de publicar.',
    categoria: 'software',
    seccion: 'Software y web',
    lectura: 10,
    publicado: '2026-08-18',
    actualizado: '2026-12-26',
    relacionadas: ['/recursos/reservas-en-tu-web', '/comparativa/tentare-vs-glofox'],
  },
];

/**
 * La pieza destacada del listado. Desde el 7-oct-2026 es un ARTÍCULO de datos
 * (lib/recursos/articulos/meta.ts), el pilar «cómo gestionar un estudio», que
 * enlaza a casi todo lo demás; antes era la guía de bajas, ya pasada a datos.
 */
export const DESTACADA = 'como-gestionar-un-estudio-de-pilates';

export function guia(slug: string): Guia {
  const g = GUIAS.find((x) => x.slug === slug);
  if (!g) throw new Error(`No hay ninguna guía «${slug}» en lib/recursos/guias.ts`);
  return g;
}

export const urlGuia = (slug: string) => `/recursos/${slug}`;

/** La última fecha del contenido: la revisión si la hay, si no la publicación. */
export const fechaModificada = (g: Guia) => g.actualizado ?? g.publicado;

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** '2026-08-06' → 'ago 2026'. Sin Intl: el mismo texto en servidor, cliente y test. */
export function mesCorto(fecha: string): string {
  const [anio, mes] = fecha.split('-');
  return `${MESES[Number(mes) - 1]} ${anio}`;
}

/** '2026-08-06' → '6 ago 2026': la fecha de las tarjetas y de la firma. */
export const fechaCorta = (fecha: string) => `${Number(fecha.split('-')[2])} ${mesCorto(fecha)}`;
