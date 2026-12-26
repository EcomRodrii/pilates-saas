// Aparte de `bienvenida-nueva.ts` para que el registro, que es público, no cargue la bienvenida entera. Puro, sin `@/`.

import { PUESTA_EN_MARCHA } from '../gestion/alta-en-panel.ts';
import { esMovilDelEquipo } from '../gestion/direcciones.ts';

/**
 * A dónde pasa un estudio recién creado: el panel le pone la bienvenida delante en cualquier pantalla. En un teléfono
 * `/dashboard` es Tentare Manager, que solo lo mandaría a esta otra: se va directo, sin cargar otra aplicación en medio.
 */
export function puertaDeLaBienvenida(userAgent: string | null | undefined): string {
  return esMovilDelEquipo(userAgent) ? PUESTA_EN_MARCHA : '/dashboard';
}
