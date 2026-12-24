import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Abrir un estudio de Pilates, yoga o barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Abre tu estudio con las reservas en marcha.', 'Horario, bonos, app y cobros listos antes del primer día. Empieza gratis.', '/soluciones/abrir-un-estudio');
}
