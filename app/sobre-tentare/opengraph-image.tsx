import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Sobre Tentare — plataforma de gestión para centros de Pilates (Reformer, Mat o suelo), yoga y barre';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Sobre Tentare.', 'Plataforma española de gestión integral para centros de Pilates, yoga y barre.');
}
