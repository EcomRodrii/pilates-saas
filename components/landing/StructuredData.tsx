import { FAQ_ITEMS } from './data';
import { softwareApplicationLd as softwareApplicationLdCompartido } from '@/lib/seo/software-application';
import { paginaLd } from '@/lib/seo/imagenes-web';
import { BASE_URL } from '@/lib/seo/paginas';

export function StructuredData() {
  const softwareApplicationLd = softwareApplicationLdCompartido();

  // La home actual muestra capturas del producto, no el vídeo de la home anterior.
  // El marcado de vídeo debe acompañar al reproductor cuando se vuelva a mostrar.

  // La portada: de qué trata, su imagen principal (el panel) y las demás, y qué dos trozos la resumen si se lee en voz alta: el
  // titular y la definición «¿Qué es Tentare?».
  const paginaPrincipalLd = paginaLd('/', {
    mainEntity: { '@id': `${BASE_URL}/#software` },
    speakable: { '@type': 'SpeakableSpecification', cssSelector: ['#lf-h1', '#que-es-tentare'] },
  });

  const faqPageLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_ITEMS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(paginaPrincipalLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareApplicationLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqPageLd).replace(/</g, '\\u003c') }}
      />
    </>
  );
}
