import { FOTOS, rutaFoto, type DatosFoto, type NombreFoto } from '../../components/home-nueva/fotos.ts';
import { ANCHOS_PORTADA, portadaDe, rutaPortadaFuncion, solucionDe } from '../../components/funcionalidades/portadas.ts';
import { DISCIPLINAS, disciplinaDe, rutaDisciplina, type Disciplina } from '../../components/soluciones/disciplinas/fotos.ts';
import { CAPTURAS_APP, MEDIDAS_CAPTURA_APP, rutaCapturaApp } from '../../components/web/home/capturas-app.ts';
import { BASE_URL, paginaDe, urlDe } from './paginas.ts';

// Las imágenes que se indexan de cada página: de aquí salen los nodos `ImageObject` de su JSON-LD y sus entradas en el mapa del sitio.
// Solo las que explican la página. Los fondos y las fotos de cierre, que se repiten entre páginas, no cuentan nada de ella.
//
// Autoría: las capturas del producto son de Tentare y llevan `creator`. Las fotos no: consta que podemos publicarlas, no quién las hizo,
// y un dato estructurado no es sitio para suponerlo.

export interface ImagenWeb {
  url: string;
  ancho: number;
  alto: number;
  descripcion: string;
  titulo: string;
  propia: boolean;
}

const deFoto = (nombre: NombreFoto, descripcion?: string): ImagenWeb => {
  const f: DatosFoto = FOTOS[nombre];
  const ancho = Math.max(...f.anchos);
  return {
    url: `${BASE_URL}${rutaFoto(f.archivo, ancho, 'webp')}`,
    ancho,
    alto: Math.round((ancho * f.alto) / f.ancho),
    descripcion: descripcion ?? f.alt,
    titulo: f.titulo,
    propia: Boolean(f.propia),
  };
};

const deDisciplina = (d: Disciplina): ImagenWeb => {
  const f = DISCIPLINAS[d];
  return { url: `${BASE_URL}${rutaDisciplina(d, f.ancho, 'webp')}`, ancho: f.ancho, alto: f.alto, descripcion: f.alt, titulo: f.titulo, propia: false };
};

/** Los renders de public/producto/portadas/. */
const MEDIDAS_OBJETO = { ancho: 880, alto: 440 };

const FOTOS_HOME: NombreFoto[] = [
  'productoCalendario', 'diaAntes', 'diaClase', 'diaDespues', 'diaFuera',
  'productoCobros', 'productoClientes', 'productoInformes', 'traerDatos', 'comunidad',
];

/** La primera es la principal. Vacío si la página no tiene imágenes propias. */
export function imagenesDePagina(path: string): ImagenWeb[] {
  if (path === '/') {
    return [
      ...FOTOS_HOME.map((n) => deFoto(n)),
      ...Object.values(CAPTURAS_APP).map((c) => ({
        url: `${BASE_URL}${rutaCapturaApp(c.n, 780, 'webp')}`, ...MEDIDAS_CAPTURA_APP, descripcion: c.alt, titulo: c.titulo, propia: true,
      })),
    ];
  }
  // Las páginas por disciplina: la foto de su portada, entera (la cuadrada es solo para tarjetas y miniaturas).
  const disciplina = disciplinaDe(path);
  if (disciplina) return [deDisciplina(disciplina)];
  if (path === '/soluciones') return (Object.keys(DISCIPLINAS) as Disciplina[]).map(deDisciplina);
  const funcion = portadaDe(path);
  const imagen = (funcion ?? solucionDe(path))?.imagen;
  const lista: ImagenWeb[] = [];
  if (imagen) {
    const lado = Math.max(...ANCHOS_PORTADA);
    lista.push({
      url: `${BASE_URL}${imagen.tipo === 'foto' ? rutaPortadaFuncion(imagen.archivo, lado, 'webp') : imagen.src}`,
      ...(imagen.tipo === 'foto' ? { ancho: lado, alto: lado } : MEDIDAS_OBJETO),
      descripcion: imagen.alt,
      titulo: paginaDe(path)?.etiqueta ?? '',
      propia: false,
    });
  }
  if (funcion?.pantalla) lista.push(deFoto(funcion.pantalla.foto, funcion.pantalla.alt));
  return lista;
}

const ORGANIZACION = { '@id': `${BASE_URL}/#organizacion` };

/** Un nodo `ImageObject`. `principal`: la imagen que representa a la página. */
export function imagenLd(i: ImagenWeb, principal = false) {
  return {
    '@type': 'ImageObject',
    '@id': `${i.url}#imagen`,
    contentUrl: i.url,
    url: i.url,
    width: i.ancho,
    height: i.alto,
    name: i.titulo,
    caption: i.descripcion,
    description: i.descripcion,
    encodingFormat: 'image/webp',
    inLanguage: 'es-ES',
    ...(principal ? { representativeOfPage: true } : {}),
    ...(i.propia ? { creator: ORGANIZACION, creditText: 'Tentare', copyrightHolder: ORGANIZACION } : { publisher: ORGANIZACION }),
  };
}

/**
 * El nodo `WebPage` de una página del registro, con sus imágenes. Cuelga de la web y habla del producto por `@id`
 * (components/OrganizationStructuredData.tsx y lib/seo/software-application.ts): una sola entidad para todo el sitio.
 */
export function paginaLd(path: string, extra: Record<string, unknown> = {}) {
  const pagina = paginaDe(path);
  if (!pagina) return null;
  const imagenes = imagenesDePagina(path);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${path === '/' ? `${BASE_URL}/` : urlDe(path)}#pagina`,
    name: pagina.titulo,
    description: pagina.descripcion,
    url: urlDe(path),
    inLanguage: 'es-ES',
    isPartOf: { '@id': `${BASE_URL}/#web` },
    about: { '@id': `${BASE_URL}/#software` },
    publisher: ORGANIZACION,
    ...(pagina.actualizado ? { dateModified: pagina.actualizado } : {}),
    ...(imagenes.length ? { primaryImageOfPage: imagenLd(imagenes[0], true), image: imagenes.slice(1).map((i) => imagenLd(i)) } : {}),
    ...extra,
  };
}
