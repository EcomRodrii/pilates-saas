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

/** En el teléfono, las pantallas del panel con la forma de la app de Shopify (`app/estilos/panel-movil.css`). Se estrenó en
 *  un estudio y el 30-dic-2026 se abrió a todos; para volver atrás basta con devolver aquí una lista. */
export function esPilotoPanelMovil(studioId: string | null | undefined): boolean {
  return !!studioId;
}
