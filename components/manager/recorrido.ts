// Las pantallas de Manager pisadas en este documento. En memoria: al recargar se empieza de cero.
import { apilar, pestanaActiva, seccionDeLaPila } from '@/lib/gestion/navegacion';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

let pila: string[] = [];

/** Al montarse una pantalla: queda apuntada y, si se estaba volviendo a ella, ya se puede enseñar. */
export function anotarPantalla(ruta: string): void {
  pila = apilar(pila, ruta);
  montada?.();
}
export const pestanaDe = (ruta: string) => pestanaActiva(pila, ruta);
/** De qué sección se viene, para marcarla en el menú. */
export const seccionDeAntes = (secciones: readonly string[]) => seccionDeLaPila(pila, secciones);

/** Lo que la fila tocada ya dice de la pantalla a la que lleva. Así entra con su título puesto, y no con uno de paso que cambia a mitad. */
export interface Sabido { titulo: string; sub?: string }
const sabido = new Map<string, Sabido>();
/** `id`: el de la clase, el cliente o quien sea del equipo. Solo en memoria: hay nombres. */
export const adelantar = (id: string, que: Sabido): void => { sabido.set(id, que); };
export const loSabido = (id: string): Sabido | undefined => sabido.get(id);

/** Entrar en una clase, una ficha o una pantalla de dentro: empuja desde la derecha (marco.css, `gm-entra`). */
export const EMPUJE = ['gm-empuje'];
/** De una pestaña a otra, abrir el menú y saltar desde él: la de antes se quita y la nueva aflora. */
export const FUNDIDO = ['gm-fundido'];

// Volver con el historial no pasa por las transiciones de React: esta se lleva a mano sobre la página entera. La
// pantalla que se deja sale por donde entró y la de antes vuelve a su sitio debajo. Donde el navegador no las tenga,
// la pantalla que se monta justo después de «Atrás» entra con su propia animación (`data-vuelve`).
let montada: (() => void) | null = null;
let vueltaEn = 0;
export const vieneDeVuelta = () => Date.now() - vueltaEn < 700;
/** Lo que se espera a la pantalla de antes. Casi siempre ya está en memoria; si no llega, se sigue sin ella. */
const ESPERA_MS = 500;

/** «Atrás» y cerrar el menú: a la pantalla anterior de Manager, o a Hoy si se entró directo. Nunca fuera de la app. */
export function volver(router: { back: () => void; replace: (ruta: string) => void }, como: 'atras' | 'fundido' = 'atras'): void {
  const ir = () => { if (pila.length > 1) router.back(); else router.replace(INICIO_MANAGER); };
  const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (quieto || typeof document.startViewTransition !== 'function') {
    vueltaEn = Date.now();
    ir();
    return;
  }
  const raiz = document.documentElement;
  raiz.dataset.gmVuelta = como;
  const t = document.startViewTransition(() => new Promise<void>((listo) => {
    const fin = () => { montada = null; clearTimeout(tope); listo(); };
    const tope = setTimeout(fin, ESPERA_MS);
    montada = fin;
    ir();
  }));
  // Una transición que empieza corta la anterior: `finished` se cumple igual, y la marca no se queda puesta.
  void t.finished.catch(() => undefined).then(() => { delete raiz.dataset.gmVuelta; });
}
