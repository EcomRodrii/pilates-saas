// ─────────────────────────────────────────────────────────────────────────────
// JSON-LD de /recursos: BlogPosting de cada guía y Blog del listado.
//
// Funciones puras (se prueban con `node --test` en schema.test.ts); los
// componentes de components/recursos/ArticleStructuredData.tsx solo las pintan.
// Todo lo que es de la guía —fechas, sección— sale de lib/recursos/guias.ts y
// sus fotos, de lib/recursos/imagenes.ts; el titular y la descripción siguen
// llegando de cada page.tsx, que es donde viven su <h1> y su metadata.
//
// Sin alias `@/`: mismo motivo que guias.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { LEGAL } from '../legal-info.ts';
import { AUTOR_BLOG, ID_AUTOR, URL_AUTOR } from '../blog/autor.ts';
import { GUIAS, fechaModificada, guia, urlGuia } from './guias.ts';
import { ARTICULOS_META } from './articulos/meta.ts';
import { fechaArticulo, urlArticulo } from './articulos/util.ts';
import { fotosDeGuia, imagenBlogLd, imagenCanonica, imagenesOpenGraph, portadaDeGuia, rutaSocial, TAMANO_SOCIAL } from './imagenes.ts';

/** `@id` estable del Blog: el mismo en el listado y en el `isPartOf` de cada guía. */
export const ID_BLOG = `${LEGAL.url}/recursos#blog`;

const IDIOMA = 'es-ES';

/**
 * El autor del blog personal del fundador (lib/blog/autor.ts), por @id. Su página es /blog/marcos-roca, donde se define el
 * Person completo; aquí solo se refiere a él. Las guías de /recursos NO las firma él: ver AUTOR_GUIAS.
 */
export const AUTOR = { '@type': 'Person', '@id': ID_AUTOR, name: AUTOR_BLOG.nombre, jobTitle: AUTOR_BLOG.cargo, url: URL_AUTOR } as const;

/** Quién firma las guías de /recursos, tal como se lee en ellas (decisión del fundador, 26-dic-2026). Sin foto. */
export const FIRMA_GUIAS = 'Admin de Tentare';

/**
 * El autor de las guías en los datos estructurados: Tentare, la misma Organization de cada página. No se inventa una
 * persona detrás de la firma, y el nombre es el de la entidad para no darle dos a la misma.
 */
export const AUTOR_GUIAS = { '@type': 'Organization', '@id': `${LEGAL.url}/#organizacion`, name: LEGAL.marca, url: LEGAL.url } as const;

/** El editor: la misma Organization que pinta cada página (por @id). */
export const PUBLISHER = {
  '@type': 'Organization',
  // El mismo @id y el mismo logo que la Organization de la página
  // (components/OrganizationStructuredData.tsx): una editorial con otro logo y
  // sin @id se leía como una segunda organización.
  '@id': `${LEGAL.url}/#organizacion`,
  name: LEGAL.marca,
  url: LEGAL.url,
  logo: { '@type': 'ImageObject', url: `${LEGAL.url}/icon-512.png`, width: 512, height: 512 },
} as const;

/**
 * Las imágenes del BlogPosting de una guía: la portada primero, la misma recortada a 1200×630 (la que se comparte) y las
 * de dentro del texto. Google pide al menos una de 1200 px de ancho para enseñarla grande.
 */
export function imagenesGuia(slug: string) {
  const [portada, ...interiores] = fotosDeGuia(slug);
  if (!portada) return [];
  return [
    imagenBlogLd(portada, true),
    { '@type': 'ImageObject', url: `${LEGAL.url}${rutaSocial(portada)}`, ...TAMANO_SOCIAL },
    ...interiores.map((i) => imagenBlogLd(i)),
  ];
}

export function blogPostingLd({ slug, titulo, descripcion }: { slug: string; titulo: string; descripcion: string }) {
  const g = guia(slug);
  const url = `${LEGAL.url}${urlGuia(slug)}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: titulo,
    description: descripcion,
    url,
    image: imagenesGuia(slug),
    datePublished: g.publicado,
    dateModified: fechaModificada(g),
    inLanguage: IDIOMA,
    articleSection: g.seccion,
    author: AUTOR_GUIAS,
    publisher: PUBLISHER,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    isPartOf: { '@type': 'Blog', '@id': ID_BLOG },
  };
}

/** El listado /recursos como Blog, con SOLO las guías publicadas (las que tienen página). */
export function blogLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': ID_BLOG,
    name: 'Blog de Tentare',
    description: 'Guías prácticas para propietarios de estudios de Pilates, yoga y barre: ocupación, precios, sustituciones, retención y la parte administrativa que nadie te contó.',
    url: `${LEGAL.url}/recursos`,
    inLanguage: IDIOMA,
    publisher: PUBLISHER,
    blogPost: [
      ...ARTICULOS_META.map((a) => ({
        '@type': 'BlogPosting',
        headline: a.titulo,
        url: `${LEGAL.url}${urlArticulo(a.slug)}`,
        datePublished: a.publicado,
        dateModified: fechaArticulo(a),
        author: AUTOR_GUIAS,
        image: portadaLd(a.slug),
      })),
      ...GUIAS.map((g) => ({
        '@type': 'BlogPosting',
        headline: g.titulo,
        url: `${LEGAL.url}${urlGuia(g.slug)}`,
        datePublished: g.publicado,
        dateModified: fechaModificada(g),
        author: AUTOR_GUIAS,
        image: portadaLd(g.slug),
      })),
    ],
  };
}

/** La portada en corto, para el listado: el nodo entero va en la página de cada guía. */
function portadaLd(slug: string) {
  const { ruta, ancho, alto } = imagenCanonica(portadaDeGuia(slug)!);
  return { '@type': 'ImageObject', url: `${LEGAL.url}${ruta}`, width: ancho, height: alto };
}

/** Los campos de artículo del Open Graph de una guía (se suman a los de su metadata). */
export function openGraphGuia(slug: string) {
  const g = guia(slug);
  return {
    publishedTime: g.publicado,
    modifiedTime: fechaModificada(g),
    authors: [FIRMA_GUIAS],
    section: g.seccion,
    images: imagenesOpenGraph(slug),
  };
}

/** Para el sitemap: todas las fotos de una guía (la portada y las de dentro), en URL absoluta. */
export function imagenesSitemap(path: string): string[] {
  const slug = path.startsWith('/recursos/') ? path.slice('/recursos/'.length) : '';
  return fotosDeGuia(slug).map((i) => `${LEGAL.url}${imagenCanonica(i).ruta}`);
}
