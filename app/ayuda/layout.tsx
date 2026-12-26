import type { Metadata } from 'next';
import { urlDe } from '@/lib/seo/paginas';

// La metadata de la portada del Centro de Ayuda, que heredan sus categorías y
// artículos si no escriben la suya.
export const metadata: Metadata = {
  title: 'Centro de Ayuda — Documentación de Tentare',
  description:
    'La documentación oficial de Tentare: cómo configurar tu estudio, reservas, pagos, bonos, el portal de reservas, el widget y qué hacer cuando algo falla.',
  alternates: { canonical: urlDe('/ayuda') },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    title: 'Centro de Ayuda — Tentare',
    description: 'La documentación oficial de Tentare, paso a paso.',
    url: urlDe('/ayuda'),
    images: [{ url: '/ayuda/opengraph-image' }],
  },
};

export default function AyudaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
