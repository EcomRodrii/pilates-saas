'use client';

// El paso de una pantalla a la siguiente en el alta (Cuenta → … → Tu sala): la que
// está sale (120 ms), se cambia, y la nueva entra por el lado hacia el que se avanza.
//
// `pasar(dir, hacer)` NUNCA pierde un cambio: si llega otro mientras la pantalla
// todavía sale, se pone a la cola y se hacen los dos, en orden. Lo que va dentro
// es estado del alta (la cuenta creada, el estudio montado), no solo dibujo.

import { useCallback, useEffect, useRef, useState } from 'react';

export type Sentido = 1 | -1;

export interface Paso {
  /** '' = quieta (también en el HTML del servidor: el formulario se ve sin esperar a nadie). */
  fase: '' | 'sale' | 'entra';
  dir: Sentido;
  /** Cuántas pantallas han pasado: alterna las animaciones que tienen que volver a empezar. */
  vuelta: number;
  /**
   * Recién llegada: el ratón todavía no la pulsa. Los botones principales caen en el mismo sitio de una pantalla
   * a otra, y sin esta espera la segunda mitad de un doble clic contestaba por la nueva.
   */
  asentando?: boolean;
}

const SALIDA_MS = 120;
const ASENTARSE_MS = 300;

export function conMenosMovimiento(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** El foco va al título (se lee la pantalla nueva) o al código, que es lo único que hay que escribir ahí. */
function enfocarPantalla() {
  const raiz = document.querySelector<HTMLElement>('.al');
  const donde = raiz?.querySelector<HTMLElement>('[data-al-primero]') ?? raiz?.querySelector<HTMLElement>('[data-titulo]');
  donde?.focus({ preventScroll: true });
  raiz?.scrollIntoView({ block: 'start' });
}

export function usePaso(inicial: Paso = { fase: '', dir: 1, vuelta: 0 }) {
  const [paso, setPaso] = useState<Paso>(inicial);
  const relojes = useRef(new Set<ReturnType<typeof setTimeout>>());
  const cola = useRef<(() => void)[]>([]);

  // Si la primera pantalla ya entra como un paso (la bienvenida), el foco va a ella como a las demás.
  const entraYa = inicial.fase === 'entra';
  useEffect(() => {
    const vivos = relojes.current;
    if (entraYa) vivos.add(setTimeout(enfocarPantalla, 30));
    return () => { for (const t of vivos) clearTimeout(t); vivos.clear(); };
  }, [entraYa]);

  const luego = useCallback((ms: number, f: () => void) => {
    const t = setTimeout(() => { relojes.current.delete(t); f(); }, ms);
    relojes.current.add(t);
  }, []);

  // La espera cuenta desde que la pantalla nueva SE VE (el segundo fotograma), no desde que React la pone: en
  // un móvil lento, pintarla tarda más que la propia espera y el doble clic se colaba igual.
  const { asentando, vuelta } = paso;
  useEffect(() => {
    if (!asentando) return;
    let reloj: ReturnType<typeof setTimeout> | undefined;
    let foto = requestAnimationFrame(() => {
      foto = requestAnimationFrame(() => {
        reloj = setTimeout(() => setPaso(p => (p.asentando ? { ...p, asentando: false } : p)), ASENTARSE_MS);
      });
    });
    return () => { cancelAnimationFrame(foto); clearTimeout(reloj); };
  }, [asentando, vuelta]);

  const pasar = useCallback((dir: Sentido, hacer: () => void) => {
    cola.current.push(hacer);
    if (cola.current.length > 1) return;
    const llegar = () => {
      const pendientes = cola.current;
      cola.current = [];
      for (const f of pendientes) f();
      setPaso(p => ({ fase: 'entra', dir, vuelta: p.vuelta + 1, asentando: true }));
      luego(30, enfocarPantalla);
    };
    if (conMenosMovimiento()) { llegar(); return; }
    setPaso(p => ({ ...p, fase: 'sale', dir, asentando: false }));
    luego(SALIDA_MS, llegar);
  }, [luego]);

  return { paso, pasar, luego };
}
