import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Programa para centros y estudios de yoga | Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('El programa de gestión para tu centro de yoga.', 'Reservas, bonos, mensualidades y una app con tu marca. Gratis hasta 150 reservas en los últimos 30 días.', '/soluciones/estudio-de-yoga');
}
