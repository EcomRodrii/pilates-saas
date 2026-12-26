// ─────────────────────────────────────────────────────────────────────────────
// Todas las guías del blog en un solo formato: los artículos escritos como datos (lib/recursos/articulos) y las cinco guías
// con página propia (guias.ts). De aquí salen el listado /recursos, «Sigue leyendo» y la cabecera de cada guía.
//
// Solo metadatos: el cuerpo de los artículos no entra. Sin alias `@/`: lo lee `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import { ARTICULOS_META } from './articulos/meta.ts';
import { masReciente } from './articulos/relacionados.ts';
import { fechaArticulo, minutosLectura } from './articulos/util.ts';
import { GUIAS, type CategoriaRecursos } from './guias.ts';

export interface TarjetaBlog {
  slug: string;
  titulo: string;
  resumen: string;
  categoria: CategoriaRecursos;
  /** La sección que se lee encima del título. */
  seccion: string;
  publicado: string;
  actualizado?: string;
  /** La última fecha del contenido. */
  fecha: string;
  minutos: number;
  relacionadas: readonly string[];
}

export const TARJETAS: readonly TarjetaBlog[] = [
  ...ARTICULOS_META.map((a): TarjetaBlog => ({
    slug: a.slug, titulo: a.titulo, resumen: a.resumen, categoria: a.categoria, seccion: a.seccion,
    publicado: a.publicado, actualizado: a.actualizado, fecha: fechaArticulo(a), minutos: minutosLectura(a.palabras), relacionadas: a.relacionadas,
  })),
  ...GUIAS.map((g): TarjetaBlog => ({
    slug: g.slug, titulo: g.titulo, resumen: g.resumen, categoria: g.categoria, seccion: g.seccion,
    publicado: g.publicado, actualizado: g.actualizado, fecha: fechaArticulo(g), minutos: g.lectura, relacionadas: g.relacionadas,
  })),
];

const POR_SLUG = new Map(TARJETAS.map((t) => [t.slug, t]));

export function tarjeta(slug: string): TarjetaBlog {
  const t = POR_SLUG.get(slug);
  if (!t) throw new Error(`No hay ninguna guía «${slug}» en el blog`);
  return t;
}

/** Las más recientes primero (última revisión; a igualdad, publicación). */
export const recientes = (cuantas: number, fuera: readonly string[] = []) =>
  TARJETAS.filter((t) => !fuera.includes(t.slug)).toSorted(masReciente).slice(0, cuantas);

// ─── El listado ──────────────────────────────────────────────────────────────

/** Lo que abre el listado: la destacada (DESTACADA en guias.ts) y dos a su lado. */
export const AL_LADO_DE_LA_DESTACADA = ['rentabilidad-estudio-de-pilates', 'mejor-software-para-estudios-de-pilates'] as const;

/**
 * Las que van primero en su sección del listado, elegidas a mano. El resto de la categoría sigue detrás por fecha. Solo salen
 * las que caben en la fila; todas están en «Todas las guías» y en «Ver todo».
 */
const PRIMERO = [
  'como-abrir-un-estudio-de-pilates', 'como-abrir-un-estudio-de-yoga', 'cuanto-cuesta-abrir-un-estudio-de-pilates', 'requisitos-para-abrir-un-estudio-de-pilates',
  'rentabilidad-estudio-de-pilates', 'precio-clase-de-pilates', 'bonos-de-pilates', 'ocupacion-clases-valle',
  'como-gestionar-un-estudio-de-pilates', 'politica-de-cancelacion-de-clases', 'reducir-cancelaciones-ultima-hora', 'plantilla-control-de-asistencia-pilates',
  'mejor-software-para-estudios-de-pilates', 'software-pilates-gratis', 'bsport-vs-timp', 'checklist-elegir-software-estudio',
];
const puesto = (slug: string) => { const i = PRIMERO.indexOf(slug); return i < 0 ? PRIMERO.length : i; };

export const tarjetasDeCategoria = (categoria: CategoriaRecursos): TarjetaBlog[] =>
  TARJETAS.filter((t) => t.categoria === categoria).toSorted((a, b) => puesto(a.slug) - puesto(b.slug) || masReciente(a, b));
