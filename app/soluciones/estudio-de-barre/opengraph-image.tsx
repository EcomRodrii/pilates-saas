import { OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, generarOgImage } from '@/lib/og-image';

export const alt = 'Programa para centros y estudios de barre | Tentare';
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

export default async function Image() {
  return generarOgImage('El programa de gestión para tu estudio de barre.', 'El aforo de cada clase, lista de espera, membresías y reservas online, con una app con tu marca.', '/soluciones/estudio-de-barre');
}
