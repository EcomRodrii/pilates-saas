import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'API de Tentare para desarrolladores';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('API de Tentare para desarrolladores.', 'Autenticación, permisos, sedes y especificación OpenAPI.');
}
