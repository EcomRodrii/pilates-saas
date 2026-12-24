import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'TPV y caja para estudios de Pilates, yoga y barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Cobra en el mostrador y cuadra la caja al cerrar.', 'Cada venta, a la ficha de su cliente; y el arqueo, al final del día.', '/funcionalidades/tpv-y-caja');
}
