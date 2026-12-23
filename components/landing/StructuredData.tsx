import { FAQ_ITEMS } from './data';
import { softwareApplicationLd as softwareApplicationLdCompartido } from '@/lib/seo/software-application';

export function StructuredData() {
  const softwareApplicationLd = softwareApplicationLdCompartido();

  // La home actual muestra capturas del producto, no el vídeo de la home anterior.
  // El marcado de vídeo debe acompañar al reproductor cuando se vuelva a mostrar.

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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareApplicationLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqPageLd).replace(/</g, '\\u003c') }}
      />
    </>
  );
}
