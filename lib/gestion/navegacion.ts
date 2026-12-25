// El recorrido dentro de Manager: para que «Atrás» no saque de la app y la pestaña activa sea de la que se viene.
// Puro y sin `@/` (navegacion.test.ts).

/** Las secciones de la barra. «Buscar» es una más: su círculo se queda marcado en la ficha que se abre desde ahí. */
export const PESTANAS_MANAGER = ['/manager/hoy', '/manager/agenda', '/manager/clientes', '/manager/mas', '/manager/buscar'] as const;

/** La pila tras pasar a `ruta`: volver a la anterior la desapila; cualquier otra cosa apila. */
export function apilar(pila: readonly string[], ruta: string): string[] {
  if (pila[pila.length - 1] === ruta) return [...pila];
  if (pila[pila.length - 2] === ruta) return pila.slice(0, -1);
  return [...pila, ruta].slice(-20);
}

/** La pestaña de la que cuelga lo que se ve: la última pisada. Entrando directo a una ficha, la suya. */
export function pestanaActiva(pila: readonly string[], ruta: string): string {
  for (const r of [ruta, ...[...pila].reverse()]) {
    if ((PESTANAS_MANAGER as readonly string[]).includes(r)) return r;
  }
  if (ruta.startsWith('/manager/clientes/')) return '/manager/clientes';
  // Las pantallas que cuelgan de «Más».
  return /^\/manager\/(fichar|disponibilidad|ausencias|perfil|ajustes|cobros|informes|equipo|kiosco)(\/|$)/.test(ruta) ? '/manager/mas' : '/manager/hoy';
}
