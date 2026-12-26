'use client';

// «Acabo de crear mi estudio y voy hacia su bienvenida»: una marca de la pestaña (sessionStorage) que pone
// `alta-nueva.tsx` al llegar a «Tu estudio ya existe», con el nombre del estudio. Mientras está puesta, el panel sigue
// pintando esa misma pantalla en vez de su esqueleto claro: sin ella, se veía un instante el panel y, de golpe, la
// bienvenida oscura («un engaño de ir al panel», 20-nov-2026).
// Se quita sola cuando la bienvenida aparece o el estudio ya la tiene vista.

import { useSyncExternalStore } from 'react';

const CLAVE = 'tentare-alta-en-curso';
const oyentes = new Set<() => void>();
const avisar = () => { for (const f of oyentes) f(); };

function leer(): string | null {
  try {
    const v = window.sessionStorage.getItem(CLAVE);
    // Hasta el 26-dic-2026 la marca era un '1', sin el nombre: una pestaña abierta durante el cambio.
    return v === '1' ? '' : v;
  } catch { return null; }
}

export function marcarAltaEnCurso(nombreEstudio: string): void {
  try { window.sessionStorage.setItem(CLAVE, nombreEstudio); } catch { /* sin almacenamiento: el esqueleto de siempre */ }
  avisar();
}

export function limpiarAltaEnCurso(): void {
  try { window.sessionStorage.removeItem(CLAVE); } catch { /* idem */ }
  avisar();
}

/** El nombre del estudio que acaba de crear en esta pestaña, o `null` si no viene de ahí. En el servidor, siempre `null`. */
export function useAltaEnCurso(): string | null {
  return useSyncExternalStore(
    (cb) => { oyentes.add(cb); return () => { oyentes.delete(cb); }; },
    leer,
    () => null,
  );
}
