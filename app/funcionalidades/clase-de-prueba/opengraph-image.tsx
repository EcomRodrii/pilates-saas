import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Clase de prueba para estudios de Pilates, yoga y barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Una clase de prueba por persona.', 'Con tu precio y tus reglas, sin que se la quede quien ya es cliente.', '/funcionalidades/clase-de-prueba');
}
