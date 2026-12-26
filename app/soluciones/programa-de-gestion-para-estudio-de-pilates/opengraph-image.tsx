import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Programa de gestión para centros de Pilates y Reformer | Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('El programa de gestión para tu centro de Pilates.', 'Reservas por reformer, plazas fijas, recuperaciones, mensualidades y cobros, con una app con tu marca.', '/soluciones/programa-de-gestion-para-estudio-de-pilates');
}
