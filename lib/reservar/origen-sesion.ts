// El origen de la visita, entre el enlace que se abre y el alta o la compra.
//
// Se recuerda SOLO EN MEMORIA, mientras la página sigue abierta: nada en
// `sessionStorage`, `localStorage` ni cookies. Saber por qué canal llegó una
// clienta es medición, no algo imprescindible para reservar, y guardarlo en su
// dispositivo pediría consentimiento (art. 22.2 LSSI). Leer `?ref=` o las UTM
// de la URL que ella misma abre no guarda nada en su dispositivo.
//
// Para que sobreviva a la vuelta del enlace de acceso por correo, viaja en esa
// URL como `?ref=` (lib/use-socia-session.ts). Si recarga a mitad, se pierde
// la atribución, nunca el alta.
import { origenDeLlegada, type ParametrosUrl } from './origen-llegada.ts';

const recordado = new Map<string, string>();

/**
 * El origen de esta visita: el de la URL si lo trae (y lo recuerda mientras la
 * página siga abierta) o, si no, el que trajo al llegar. Una URL con otro
 * origen lo sustituye: cuenta el último enlace que la trajo de verdad.
 */
export function origenDeVisita(slug: string, params: ParametrosUrl | null | undefined): string | null {
  const deUrl = origenDeLlegada(params);
  if (deUrl) {
    recordado.set(slug, deUrl);
    return deUrl;
  }
  return recordado.get(slug) ?? null;
}
