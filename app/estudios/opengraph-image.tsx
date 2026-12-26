import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Estudios de Pilates, yoga y barre con reserva online';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Encuentra tu estudio y reserva online.', 'Estudios de Pilates, yoga y barre: horario, precios y reserva.');
}
