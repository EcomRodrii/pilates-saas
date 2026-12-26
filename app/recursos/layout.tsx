import type { Metadata } from 'next';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// Los metadatos del blog. Cada guía bajo /recursos/<slug> tiene los suyos, más específicos, que Next.js fusiona por
// encima de estos (gana el campo del hijo).
// Título y descripción, del registro (lib/seo/paginas.ts): una sola frase en un solo sitio.
const pagina = paginaDe('/recursos')!;

export const metadata: Metadata = {
  // Permitir vistas previas grandes solo en esta sección editorial.
  robots: 'max-image-preview:large',
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe('/recursos') },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    locale: 'es_ES',
    title: 'El blog de Tentare',
    description: 'Guías para gestionar un estudio de Pilates, yoga y barre: abrir, llenar las clases, cobrar y elegir software.',
    url: urlDe('/recursos'),
    images: [{ url: '/recursos/opengraph-image' }],
  },
};

export default function RecursosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
