'use client';
// El origen de la visita, entre el enlace que se abre y el alta o la compra.
//
// Mismo problema que el referidor (`lib/student/referido-sesion.ts`): entre
// abrir el enlace de Instagram y crear la ficha puede haber un correo, una
// vuelta por Google o por Stripe, y la URL de vuelta ya no trae `?ref=` ni las
// UTM. Sin guardarlo, la alta quedaba sin «Llegó por».
//
// `sessionStorage`, no `localStorage`: es un dato de esta visita. Solo la
// etiqueta ya normalizada (nunca un dato personal), en el propio dominio y
// para esta pestaña; si se cierra, se pierde la atribución, nunca el alta.
import { normalizarOrigen, origenDeLlegada, type ParametrosUrl } from './origen-llegada.ts';

const clave = (slug: string) => `st_origen_${slug}`;

/**
 * El origen de esta visita: el de la URL si lo trae (y lo recuerda para el
 * resto de la visita) o, si no, el que trajo al llegar. Una URL con otro origen
 * lo sustituye: cuenta el último enlace que la trajo de verdad.
 */
export function origenDeVisita(slug: string, params: ParametrosUrl | null | undefined): string | null {
  const deUrl = origenDeLlegada(params);
  try {
    if (deUrl) {
      sessionStorage.setItem(clave(slug), deUrl);
      return deUrl;
    }
    // Se revalida al leer: lo guardado en el navegador se puede manipular.
    return normalizarOrigen(sessionStorage.getItem(clave(slug)));
  } catch {
    // Sin almacenamiento (modo privado, servidor): vale lo de la URL.
    return deUrl;
  }
}
