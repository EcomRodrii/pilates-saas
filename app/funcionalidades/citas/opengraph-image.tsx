import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Citas individuales para estudios de Pilates, yoga y barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('La sesión privada, en la misma agenda que tus clases.', 'Citas individuales con su instructor, su precio y su estado.', '/funcionalidades/citas');
}
