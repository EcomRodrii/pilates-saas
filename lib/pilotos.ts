// Funciones que se estrenan en un solo estudio antes de abrirlas a todos. Apagado para el resto; la propietaria no lo
// puede cambiar. Es solo para cambios visuales: no sirve para permisos ni para dinero.
// Encender o apagar es editar la lista y desplegar.
const PILOTO_METODO_DE_PAGO = new Set([
  'studio-1', // Pilates Boutique
]);

/** El resumen dice con qué se paga y deja cambiarlo, y avisa al elegir Apple Pay o Google Pay. */
export function esPilotoMetodoDePago(studioId: string | null | undefined): boolean {
  return !!studioId && PILOTO_METODO_DE_PAGO.has(studioId);
}

const PILOTO_FICHA_MOVIL = new Set([
  'studio-1', // Pilates Boutique
]);

/** En el teléfono, la ficha del cliente pone «Reservar» y «WhatsApp» (o «Llamar») bajo el nombre. */
export function esPilotoFichaMovil(studioId: string | null | undefined): boolean {
  return !!studioId && PILOTO_FICHA_MOVIL.has(studioId);
}
