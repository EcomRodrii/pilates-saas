// ─────────────────────────────────────────────────────────────────────────────
// Las fotos del blog (/recursos): dónde va cada una, a qué tamaños se sirve y qué se dice de ella.
//
// FUENTE ÚNICA: la portada y las fotos de dentro de cada guía, sus tarjetas, el ImageObject del JSON-LD, la imagen que se
// ve al compartir y el mapa del sitio salen de aquí. Los textos de cada foto están en imagenes-datos.ts.
//
// Los ficheros de public/recursos/imagenes los genera `node scripts/imagenes-blog.mjs` desde los originales, que no se
// suben al repo. Lo que se cuida de cada uno (petición del fundador, 26-dic-2026): nombre descriptivo, AVIF con WebP de
// respaldo, 200 KB como mucho, varios anchos, y sus textos y derechos escritos dentro del fichero (IPTC).
//
// ⚠️ Una foto publicada no cambia de nombre: su dirección es la que guardan los buscadores.
//
// Sin alias `@/`: lo leen `node --test` y los scripts.
// ─────────────────────────────────────────────────────────────────────────────

import { LEGAL } from '../legal-info.ts';
import { IMAGENES_BLOG } from './imagenes-datos.ts';

/** `portada` abre una guía; `interior` va dentro del texto; `bloque`, junto a un formulario; `franja`, de adorno arriba. */
export type UsoImagen = 'portada' | 'interior' | 'bloque' | 'franja';
export type FormatoImagen = 'avif' | 'webp';

export interface ImagenBlog {
  /** Raíz del nombre del fichero: minúsculas, sin acentos y con guiones. Describe lo que se ve. */
  archivo: string;
  uso: UsoImagen;
  /** Fotografía con el fondo hecho con IA, no una imagen creada entera: se dice qué es y no se le pone autor, porque no consta. */
  compuesta?: true;
  /** Medidas del original. Ningún derivado lo amplía. */
  ancho: number;
  alto: number;
  /** Punto que no se puede cortar al pintarla en 16:9 (`object-position`). */
  foco?: string;
  /** Solo portadas: por dónde se corta la tarjeta de compartir (px sobre un alto de 1333) o `ancha`, si el motivo ocupa todo el alto. */
  social?: number | 'ancha';
  titulo: string;
  alt: string;
  /** Lo que aporta en su guía. Sin él, la foto acompaña y no lleva pie. */
  pie?: string;
  descripcion: string;
  claves: readonly string[];
}

export const CARPETA_IMAGENES = 'recursos/imagenes';
export const PESO_MAXIMO_KB = 200;

const ANCHOS: Record<UsoImagen, Record<FormatoImagen, readonly number[]>> = {
  portada: { avif: [480, 960, 1440, 2000], webp: [960, 1440] },
  interior: { avif: [480, 960, 1440], webp: [960, 1440] },
  bloque: { avif: [480, 960, 1440], webp: [960, 1440] },
  franja: { avif: [480], webp: [480] },
};

/** Lo que se ve al compartir una guía. */
export const TAMANO_SOCIAL = { width: 1200, height: 630 } as const;

// ─── Dónde va cada foto ──────────────────────────────────────────────────────

export interface FotoColocada {
  imagen: string;
  /** El pie, si en esa guía dice otra cosa que el suyo. */
  pie?: string;
}

/** La portada de cada guía, por slug. */
export const PORTADAS: Readonly<Record<string, FotoColocada>> = {
  'como-abrir-un-estudio-de-pilates': { imagen: 'dos-amigas-rien-abrir-estudio' },
  'como-gestionar-un-estudio-de-pilates': { imagen: 'cinco-piezas-cristal-equilibrio' },
  'rentabilidad-estudio-de-pilates': { imagen: 'monedas-reloj-de-arena' },
  'mejor-software-para-estudios-de-pilates': { imagen: 'movil-pelota-pilates-bloque-yoga-zapatillas-barre' },
  'como-abrir-un-estudio-de-yoga': { imagen: 'mujer-postura-arbol-yoga' },
  'cuanto-cuesta-abrir-un-estudio-de-pilates': { imagen: 'maqueta-estudio-pilates-reformers' },
  'requisitos-para-abrir-un-estudio-de-pilates': { imagen: 'llave-cristal-carpeta-documentos' },
  'precio-clase-de-pilates': { imagen: 'etiqueta-precio-en-blanco' },
  'bonos-de-pilates': { imagen: 'tira-cinco-entradas-bono-clases' },
  'ocupacion-clases-valle': { imagen: 'pesas-rusas-blancas-una-rosa' },
  'politica-de-cancelacion-de-clases': { imagen: 'calendario-casilla-iluminada' },
  'reducir-cancelaciones-ultima-hora': { imagen: 'clase-barre-hueco-vacio' },
  'plantilla-control-de-asistencia-pilates': { imagen: 'esterillas-colores-una-enrollada' },
  'nombres-para-estudio-de-pilates': { imagen: 'rotulo-neon-ovalado-vacio' },
  'software-pilates-gratis': { imagen: 'caja-regalo-abierta-luz' },
  'bsport-vs-timp': { imagen: 'balanza-esfera-azul-esfera-naranja' },
  'checklist-elegir-software-estudio': { imagen: 'tres-casillas-verificacion' },
  'cubrir-baja-instructora': { imagen: 'manos-pasan-banda-elastica' },
  'cuanto-cobra-una-instructora-de-pilates': { imagen: 'hombre-camiseta-azul-brazos-cruzados' },
  'como-ser-instructora-de-pilates': { imagen: 'mujer-aro-pilates' },
  'facturacion-electronica-verifactu': { imagen: 'hoja-papel-se-convierte-en-datos' },
  'iva-clases-de-pilates': { imagen: 'simbolo-porcentaje-cristal' },
  'franquicia-de-pilates': { imagen: 'cuatro-tiendas-miniatura-una-encendida' },
  // Provisional: su portada (una escalera de bloques con luz) está por llegar. Mientras, la clase de reformer de la que habla
  // su primera lección, que también va dentro de «Reformer vs. mat».
  'estudios-pilates-de-exito': { imagen: 'clase-reformer-cuatro-personas', pie: 'La primera lección de las cadenas que más crecen: el reformer es su motor de ingresos.' },
  'alternativas-a-bsport': { imagen: 'tres-puertas-luces-de-colores' },
  'alternativas-a-timp': { imagen: 'cinta-luz-tres-caminos' },
  'precios-reformer-mat': { imagen: 'reformer-y-esterilla-desde-arriba' },
  'reservas-en-tu-web': { imagen: 'ventana-navegador-puerta-flecha' },
  'widget-vs-iframe-reservas-pilates': { imagen: 'ventana-navegador-pieza-puzle-rosa' },
};

export interface FotoInterior extends FotoColocada {
  /** El ancla de la sección que la lleva, detrás de su primer párrafo. `inicio`: detrás de la entrada. */
  seccion: string;
}

/** Las fotos de dentro de cada guía, junto a la sección de la que hablan. */
export const INTERIORES: Readonly<Record<string, readonly FotoInterior[]>> = {
  'como-abrir-un-estudio-de-pilates': [
    { seccion: 'local-y-equipamiento', imagen: 'medir-local-vacio-estudio' },
    { seccion: 'equipo-reservas-y-cobros', imagen: 'montar-reformer-pilates' },
  ],
  'cuanto-cuesta-abrir-un-estudio-de-pilates': [{ seccion: 'precio-de-un-reformer', imagen: 'muelles-reformer-pilates' }],
  'precios-reformer-mat': [{ seccion: 'cuanto-factura-un-reformer', imagen: 'clase-reformer-cuatro-personas' }],
  'como-ser-instructora-de-pilates': [{ seccion: 'como-ser-instructora-de-pilates-paso-a-paso', imagen: 'instructora-corrige-espalda' }],
  'como-abrir-un-estudio-de-yoga': [
    { seccion: 'estilos-y-local', imagen: 'clase-yoga-brazos-en-alto' },
    { seccion: 'material-y-precios', imagen: 'estanteria-material-yoga' },
    { seccion: 'cuanto-cuesta-y-rentabilidad', imagen: 'entrada-estudio-yoga-zapatos' },
  ],
  'mejor-software-para-estudios-de-pilates': [
    { seccion: 'mejor-software-para-pilates', imagen: 'clase-particular-reformer' },
    { seccion: 'mejor-software-para-yoga', imagen: 'profesora-corrige-postura-guerrero' },
    { seccion: 'mejor-software-para-barre', imagen: 'clase-barre-frente-al-espejo' },
  ],
  'reducir-cancelaciones-ultima-hora': [{ seccion: 'seis-medidas', imagen: 'llegada-clase-barre-bolsa' }],
  'politica-de-cancelacion-de-clases': [{ seccion: 'ventanas-reales', imagen: 'calcetines-antideslizantes-barra' }],
  'cubrir-baja-instructora': [
    { seccion: 'protocolo', imagen: 'instructora-saluda-grupo-barre' },
    { seccion: 'avisar-alumnas', imagen: 'entrenador-habla-con-grupo' },
  ],
  'ocupacion-clases-valle': [
    { seccion: 'por-que-falla', imagen: 'personas-mayores-mancuernas-colores' },
    { seccion: 'ocho-formas', imagen: 'dos-mujeres-despliegan-esterillas-yoga' },
  ],
  'como-gestionar-un-estudio-de-pilates': [
    { seccion: 'equipo', imagen: 'cuatro-instructores-recepcion' },
    { seccion: 'rutina-semanal', imagen: 'mujer-portatil-recepcion-estudio' },
  ],
  'nombres-para-estudio-de-pilates': [{ seccion: 'como-comprobar-que-el-nombre-esta-libre', imagen: 'fachada-verde-estudio-rotulo-redondo' }],
  'checklist-elegir-software-estudio': [{ seccion: 'inicio', imagen: 'hombre-tableta-centro-entrenamiento' }],
  'facturacion-electronica-verifactu': [{ seccion: 'inicio', imagen: 'pago-movil-datafono-recepcion' }],
  'reservas-en-tu-web': [{ seccion: 'inicio', imagen: 'mujer-sale-estudio-barre-movil' }],
};

/** «Empieza hoy con Tentare», encima de cada guía: de adorno, con `alt` vacío. */
export const FRANJA = ['mujer-abre-persiana-estudio-pilates', 'movil-esterilla-yoga-rosa', 'entrenador-coloca-pesas-rusas'] as const;
/** La foto que acompaña a la descarga del pie de cada guía. */
export const FOTO_DESCARGA = 'mujer-movil-recepcion-estudio-barre';

// ─── Consultas ───────────────────────────────────────────────────────────────

const POR_ARCHIVO = new Map(IMAGENES_BLOG.map((i) => [i.archivo, i]));

export function imagenBlog(archivo: string): ImagenBlog {
  const i = POR_ARCHIVO.get(archivo);
  if (!i) throw new Error(`No hay ninguna foto «${archivo}» en lib/recursos/imagenes-datos.ts`);
  return i;
}

export type FotoResuelta = ImagenBlog & { pie?: string };
const resolver = (f: FotoColocada): FotoResuelta => ({ ...imagenBlog(f.imagen), ...(f.pie ? { pie: f.pie } : {}) });

export const portadaDeGuia = (slug: string): FotoResuelta | undefined => (PORTADAS[slug] ? resolver(PORTADAS[slug]) : undefined);
export const fotosDeSeccion = (slug: string, seccion: string): FotoResuelta[] =>
  (INTERIORES[slug] ?? []).filter((f) => f.seccion === seccion).map(resolver);
/** Todas las fotos de una guía, con la portada delante. */
export function fotosDeGuia(slug: string): FotoResuelta[] {
  const portada = portadaDeGuia(slug);
  return [...(portada ? [portada] : []), ...(INTERIORES[slug] ?? []).map(resolver)];
}

// ─── Ficheros ────────────────────────────────────────────────────────────────

export const altoImagen = (i: ImagenBlog, ancho: number) => Math.round((ancho * i.alto) / i.ancho);
export const anchosImagen = (i: ImagenBlog, formato: FormatoImagen) => ANCHOS[i.uso][formato].filter((a) => a <= i.ancho);
export const rutaImagen = (i: ImagenBlog, ancho: number, formato: FormatoImagen) => `/${CARPETA_IMAGENES}/${i.archivo}-${ancho}.${formato}`;
export const srcSetImagen = (i: ImagenBlog, formato: FormatoImagen) =>
  anchosImagen(i, formato).map((a) => `${rutaImagen(i, a, formato)} ${a}w`).join(', ');

/** La versión que se da a los buscadores y a quien no entiende AVIF: el WebP mayor. */
export function imagenCanonica(i: ImagenBlog) {
  const ancho = Math.max(...anchosImagen(i, 'webp'));
  return { ruta: rutaImagen(i, ancho, 'webp'), ancho, alto: altoImagen(i, ancho) };
}

export const rutaSocial = (i: ImagenBlog) => `/${CARPETA_IMAGENES}/${i.archivo}-compartir.jpg`;

/** Todos los ficheros que tiene que haber en public/recursos/imagenes. */
export function ficherosImagen(i: ImagenBlog): { fichero: string; ancho: number; alto: number; formato: FormatoImagen | 'jpg' }[] {
  const lista = (['avif', 'webp'] as const).flatMap((formato) =>
    anchosImagen(i, formato).map((ancho) => ({ fichero: `${i.archivo}-${ancho}.${formato}`, ancho, alto: altoImagen(i, ancho), formato })));
  return i.social === undefined
    ? lista
    : [...lista, { fichero: `${i.archivo}-compartir.jpg`, ancho: TAMANO_SOCIAL.width, alto: TAMANO_SOCIAL.height, formato: 'jpg' as const }];
}

// ─── Datos estructurados y Open Graph ────────────────────────────────────────

/**
 * El ImageObject de una foto. `digitalSourceType` dice que está hecha con IA, lo mismo que lleva escrito el fichero.
 * Los derechos son los del aviso legal del sitio.
 */
export function imagenBlogLd(i: FotoResuelta, principal = false) {
  const { ruta, ancho, alto } = imagenCanonica(i);
  const url = `${LEGAL.url}${ruta}`;
  return {
    '@type': 'ImageObject',
    '@id': `${url}#imagen`,
    url,
    contentUrl: url,
    width: ancho,
    height: alto,
    encodingFormat: 'image/webp',
    name: i.titulo,
    caption: i.pie ?? i.alt,
    description: i.descripcion,
    inLanguage: 'es-ES',
    ...(i.compuesta ? {
      digitalSourceType: 'https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource',
    } : {
      creator: { '@type': 'Organization', '@id': `${LEGAL.url}/#organizacion`, name: LEGAL.marca },
      creditText: LEGAL.marca,
      copyrightNotice: `© 2026 ${LEGAL.marca}`,
      license: `${LEGAL.url}/legal`,
      acquireLicensePage: `${LEGAL.url}/legal`,
      digitalSourceType: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
    }),
    ...(principal ? { representativeOfPage: true } : {}),
  };
}

/** `openGraph.images` de una guía: su portada, recortada a 1200×630. */
export function imagenesOpenGraph(slug: string) {
  const p = portadaDeGuia(slug);
  return p ? [{ url: `${LEGAL.url}${rutaSocial(p)}`, ...TAMANO_SOCIAL, alt: p.alt, type: 'image/jpeg' }] : [];
}
