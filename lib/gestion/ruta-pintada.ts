'use client';

// Qué pantalla se está pintando, que en el móvil no es lo que dice la barra del navegador: `/clientas/<id>` pinta
// `/manager/clientes/<id>` (`direcciones.ts`). Los segmentos salen del árbol que Next ha montado: valen igual en el servidor
// que en el navegador, y no hay que volver a mirar el dispositivo.

import { usePathname, useSelectedLayoutSegments } from 'next/navigation';

/** Desde la raíz (`app/layout.tsx` y sus proveedores): la ruta de Manager si es lo que se ve; si no, la del navegador. */
export function useRutaPintada(): string {
  const ruta = usePathname();
  const segmentos = useSelectedLayoutSegments();
  return segmentos?.[0] === 'manager' ? `/${segmentos.filter((s) => !s.startsWith('(')).join('/')}` : ruta;
}

/** Dentro del marco de Manager (`app/manager/(app)/layout.tsx`). */
export function useRutaDeManager(): string {
  return `/manager/${(useSelectedLayoutSegments() ?? []).join('/')}`;
}
