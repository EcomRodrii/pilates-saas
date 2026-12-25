// Las pantallas de Manager pisadas en este documento. En memoria: al recargar se empieza de cero.
import { apilar, pestanaActiva } from '@/lib/gestion/navegacion';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

let pila: string[] = [];

export function anotarPantalla(ruta: string): void { pila = apilar(pila, ruta); }
export const pestanaDe = (ruta: string) => pestanaActiva(pila, ruta);

/** Entrar en una clase, una ficha o una pantalla de dentro: empuja desde la derecha (manager.css, `gm-entra`). */
export const EMPUJE = ['gm-empuje'];

// El historial no dispara transiciones de vista: la pantalla que se monta justo después de «Atrás» entra con la suya.
let vueltaEn = 0;
export const vieneDeVuelta = () => Date.now() - vueltaEn < 700;

/** «Atrás» y cerrar el menú: a la pantalla anterior de Manager, o a Hoy si se entró directo. Nunca fuera de la app. */
export function volver(router: { back: () => void; replace: (ruta: string) => void }): void {
  vueltaEn = Date.now();
  if (pila.length > 1) router.back(); else router.replace(INICIO_MANAGER);
}
