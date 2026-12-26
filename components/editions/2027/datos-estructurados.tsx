import { edicionPorSlug, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { novedadesQueYaEstan } from '@/lib/editions/2027/contenido';
import { PREGUNTAS_2027 } from '@/lib/editions/2027/preguntas';
import { faqPageLd } from '@/lib/seo/faq-jsonld';
import { paginaLd } from '@/lib/seo/imagenes-web';
import { BASE_URL, urlDe } from '@/lib/seo/paginas';
import { JsonLd } from '../json-ld';

// Lo que leen los buscadores y los asistentes de IA: dónde está la página, qué es, sus novedades una a una (con el mismo
// enlace profundo que se copia en la página) y las preguntas. Solo lo que ya está: «Próximamente» no se lista como novedad.
// El producto no se vuelve a describir aquí: `about` apunta al único nodo de Tentare (lib/seo/software-application.ts).

const EDICION = edicionPorSlug('2027')!;

export function DatosEstructurados2027() {
  const url = urlDe(EDICION.ruta);
  const imagen = EDICION.imagenOg && { '@type': 'ImageObject', url: urlDe(EDICION.imagenOg), width: 1200, height: 630 };
  const bloques = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL },
        { '@type': 'ListItem', position: 2, name: 'Tentare Editions', item: urlDe(RUTA_ARCHIVO) },
        { '@type': 'ListItem', position: 3, name: `${EDICION.marca} ${EDICION.periodo}`, item: url },
      ],
    },
    paginaLd(EDICION.ruta, {
      '@type': 'CollectionPage',
      headline: `${EDICION.marca} ${EDICION.periodo}: ${EDICION.lema}`,
      datePublished: EDICION.fecha,
      ...(imagen ? { primaryImageOfPage: imagen } : {}),
      mainEntity: {
        '@type': 'ItemList',
        name: `Novedades de Tentare Editions ${EDICION.periodo}`,
        numberOfItems: novedadesQueYaEstan().length,
        itemListElement: novedadesQueYaEstan().map((n, i) => ({ '@type': 'ListItem', position: i + 1, name: n.titulo, url: `${url}#${n.id}` })),
      },
    }),
    faqPageLd(PREGUNTAS_2027),
  ];
  return <JsonLd bloques={bloques} />;
}
