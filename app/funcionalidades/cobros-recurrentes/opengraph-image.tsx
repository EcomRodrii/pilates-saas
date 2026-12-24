import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Cobros automáticos y SEPA para estudios de Pilates — Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Cobra sin perseguir a nadie.', 'Tarjeta guardada, tres intentos escalonados y remesa SEPA 19.14.', '/funcionalidades/cobros-recurrentes');
}
