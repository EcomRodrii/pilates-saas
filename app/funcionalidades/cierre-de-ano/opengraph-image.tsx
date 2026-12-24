import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Cierre de año de un estudio de Pilates, yoga o barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('El resumen que te pide tu gestoría, sin montar un Excel.', 'Lo cobrado en el año, para descargar, imprimir o enviar.', '/funcionalidades/cierre-de-ano');
}
