// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions — el registro de ediciones.
//
// Una edición es una FOTO CERRADA de lo que se publicó en un periodo, contada como presentación de producto (no como
// changelog). Este fichero es la única lista: el archivo (/editions), la puerta de publicación (proxy.ts), el sitemap y
// la cabecera de cada edición salen de aquí. Lo lee también el proxy, así que no importa nada (ni React ni Node).
//
// Añadir una edición nueva:
//   1. Una entrada aquí, arriba del todo (la más reciente primero), con su `lanzamiento` y `portada`.
//   2. Su página en app/editions/<slug>/page.tsx y su arte en components/editions/<slug>/ — cada edición tiene su propia
//      dirección artística; lo común (cabecera, barra de capítulos, dispositivos, enlaces) vive en components/editions/.
//   3. Su logo y su favicon: el símbolo de Tentare con el material de la edición (scripts/iconos-editions.mjs).
//   4. Su entrada en lib/seo/paginas.ts (app/sitemap.ts la deja fuera mientras la puerta no la abra).
//   5. Aprobarla: docs/editions/PUBLICAR.md. Sin aprobación NO se publica aunque llegue la fecha.
// ─────────────────────────────────────────────────────────────────────────────

export interface EdicionRegistrada {
  /** Segmento de la URL y clave de aprobación (`TENTARE_EDITIONS_APROBADAS`). */
  slug: string;
  /** Número de la edición en la colección (Nº 01, Nº 02…). */
  numero: number;
  /** Cómo se presenta: la primera se llamó «Tentare Edición»; desde 2027, «Tentare Editions». */
  marca: string;
  /** Rótulo corto del periodo («Invierno 26», «2027»). */
  periodo: string;
  /** El nombre de la edición («Conecta a tu cliente»). */
  lema: string;
  /** Frase de apertura («Bienvenido a 2027»). */
  saludo: string;
  /** Ruta pública de la edición. */
  ruta: string;
  /**
   * Instante de lanzamiento con su zona (ISO 8601). `null` = edición anterior a la puerta, ya publicada sin ella
   * (Invierno 26). Una edición con fecha NO se publica sin aprobación expresa, aunque la fecha haya pasado.
   */
  lanzamiento: string | null;
  /** Fecha que se enseña (YYYY-MM-DD). */
  fecha: string;
  /** Resumen para el archivo, el SEO y Open Graph. */
  descripcion: string;
  /** Qué cubierta pinta el archivo (components/editions/estanteria.tsx). */
  portada: 'invierno-26' | '2027';
  /** El símbolo de Tentare con el material de la edición (scripts/iconos-editions.mjs). El favicon va junto a su page.tsx. */
  logo: string;
  /** Imagen Open Graph (1200×630) servida desde public/. */
  imagenOg?: string;
}

export const RUTA_ARCHIVO = '/editions';
/** El logo del archivo: el símbolo en negro. */
export const LOGO_ARCHIVO = '/editions/logo.webp';

export const EDICIONES: readonly EdicionRegistrada[] = [
  {
    slug: '2027',
    numero: 2,
    marca: 'Tentare Editions',
    periodo: '2027',
    lema: 'Conecta a tu cliente',
    saludo: 'Bienvenido a 2027',
    ruta: '/editions/2027',
    // 26 de diciembre de 2026, 00:00 en la España peninsular (en invierno, UTC+1). Iba a ser el 1 de enero; el fundador la
    // adelantó el 26-dic para que los buscadores la lean antes. La otra llave, su aprobación en Vercel, no cambia.
    lanzamiento: '2026-12-26T00:00:00+01:00',
    fecha: '2026-12-26',
    descripcion:
      'Tentare en el App Store, una app nueva para tus clientes, un buscador de estudios, comunidad, membresías con tus reglas y campañas que se miden. Todo lo que cambia para conectar tu estudio con tus clientes.',
    portada: '2027',
    logo: '/editions/2027/logo.webp',
    imagenOg: '/editions/2027/og.jpg',
  },
  {
    slug: 'invierno-26',
    numero: 1,
    marca: 'Tentare Edición',
    periodo: 'Invierno 26',
    lema: 'Más de 250 actualizaciones',
    saludo: 'La primera edición',
    ruta: '/edicion/invierno-26',
    lanzamiento: null,
    fecha: '2026-11-23',
    descripcion: 'Más de 250 actualizaciones de Tentare desde la versión 1.0: la app de tus clientes, el calendario, los cobros, tu web y tu equipo.',
    portada: 'invierno-26',
    // Fuera de /editions: esta edición ya es pública y la puerta cerraría la imagen.
    logo: '/edicion/invierno-26/logo.webp',
  },
];

export function edicionPorSlug(slug: string): EdicionRegistrada | undefined {
  return EDICIONES.find((e) => e.slug === slug);
}

export function edicionPorRuta(ruta: string): EdicionRegistrada | undefined {
  return EDICIONES.find((e) => e.ruta === ruta);
}

/** «Nº 02». */
export function numeroEdicion(e: Pick<EdicionRegistrada, 'numero'>): string {
  return `Nº ${String(e.numero).padStart(2, '0')}`;
}
