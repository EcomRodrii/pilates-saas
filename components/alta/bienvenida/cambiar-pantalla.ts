'use client';

// Pasar de una pantalla del alta a la siguiente. Con la API del navegador (`startViewTransition`) la tarjeta es la misma: se
// mueve y cambia de tamaño sin que React mida nada, y el dibujo va fuera del hilo principal. Donde no existe (iOS 17 y
// anteriores) o con «reducir movimiento», la pantalla cambia igual y entra con sus propias animaciones de CSS.
//
// ⚠️ `hacer` SIEMPRE se ejecuta, una vez: dentro va el estado del alta (la cuenta creada, el estudio montado), no solo dibujo.

import { flushSync } from 'react-dom';
import { conMenosMovimiento } from '@/components/alta-nueva/foco/use-paso';

type Transicion = { ready: Promise<unknown>; finished: Promise<unknown>; updateCallbackDone: Promise<unknown> };
type ConTransiciones = Document & { startViewTransition?: (f: () => void) => Transicion };

/** El foco va a lo que hay que escribir, y si no, al título (así se lee la pantalla nueva). */
function enfocar() {
  const raiz = document.querySelector<HTMLElement>('.bz');
  const donde = raiz?.querySelector<HTMLElement>('[data-bz-primero]:not(:disabled)') ?? raiz?.querySelector<HTMLElement>('[data-titulo]');
  donde?.focus({ preventScroll: true });
}

/** Se resuelve cuando la pantalla nueva ya está quieta. `modo` `panel`: la última, la tarjeta crece hasta ser el panel. */
export async function cambiarPantalla(hacer: () => void, modo: 'paso' | 'panel' = 'paso'): Promise<void> {
  const doc = document as ConTransiciones;
  const raiz = document.documentElement;
  const cambiar = () => { flushSync(hacer); window.scrollTo(0, 0); };
  if (!doc.startViewTransition || conMenosMovimiento() || document.visibilityState !== 'visible') {
    cambiar();
    enfocar();
    if (modo === 'panel' && !conMenosMovimiento()) await new Promise((r) => setTimeout(r, 700));
    return;
  }
  raiz.setAttribute('data-vt-alta', modo);
  try {
    const t = doc.startViewTransition(cambiar);
    t.ready.catch(() => undefined); // si el navegador se la salta, no es un error
    await t.updateCallbackDone;
    enfocar();
    // Un cambio que llegue antes de acabar salta esta animación: `finished` se resuelve igual.
    await t.finished.catch(() => undefined);
  } finally {
    raiz.removeAttribute('data-vt-alta');
  }
}
