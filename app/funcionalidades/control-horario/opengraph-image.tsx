import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Control horario para estudios de Pilates, yoga y barre con Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('Cuánto ha trabajado cada instructor, sin hoja aparte.', 'Entradas, salidas y clases dadas, con lo que hay que revisar ya marcado.', '/funcionalidades/control-horario');
}
