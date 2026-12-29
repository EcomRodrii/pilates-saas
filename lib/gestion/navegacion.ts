// El recorrido por Manager y las pantallas del panel que se abren desde él: para que «Atrás» no saque de la app y la pestaña activa sea de la que se viene.
// Puro y sin `@/` (navegacion.test.ts).

import { pantallaEnMovil } from './direcciones.ts';

/** Las secciones de la barra. «Buscar» es una más: su círculo se queda marcado en la ficha que se abre desde ahí. */
export const PESTANAS_MANAGER = ['/manager/hoy', '/manager/agenda', '/manager/clientes', '/manager/cobros', '/manager/mas', '/manager/buscar'] as const;

/** La pila tras pasar a `ruta`: volver a la anterior la desapila; cualquier otra cosa apila. */
export function apilar(pila: readonly string[], ruta: string): string[] {
  if (pila[pila.length - 1] === ruta) return [...pila];
  if (pila[pila.length - 2] === ruta) return pila.slice(0, -1);
  return [...pila, ruta].slice(-20);
}

const SIN_CONSULTA = new URLSearchParams();
/** Lo mismo, dicho por su ruta de Manager: en una ventana estrecha del ordenador la pila lleva las del panel. */
const enManager = (ruta: string): string => {
  const p = pantallaEnMovil(ruta, SIN_CONSULTA);
  return p?.tipo === 'pintar' ? p.ruta : ruta;
};

/** De cuál de estas secciones se viene, o `null`: la última pisada, ella misma o una pantalla suya. */
export function seccionDeLaPila(pila: readonly string[], secciones: readonly string[]): string | null {
  for (const r of [...pila].reverse().map(enManager)) {
    const seccion = secciones.find((s) => r === s || r.startsWith(`${s}/`));
    if (seccion) return seccion;
  }
  return null;
}

/** La pestaña de la que cuelga lo que se ve: la última pisada. Entrando directo a una ficha, la suya. */
export function pestanaActiva(pila: readonly string[], ruta: string): string {
  for (const r of [ruta, ...[...pila].reverse()].map(enManager)) {
    if ((PESTANAS_MANAGER as readonly string[]).includes(r)) return r;
  }
  if (/^\/(manager\/clientes|clientas)(\/|$)/.test(ruta)) return '/manager/clientes';
  if (/^\/calendario(\/|$)/.test(ruta)) return '/manager/agenda';
  // Lo que cuelga de «Más»: lo del instructor, lo de quien lleva el estudio y las demás pantallas del panel.
  return !ruta.startsWith('/manager/') || /^\/manager\/(fichar|disponibilidad|ausencias|perfil|ajustes|informes|equipo|membresias|kiosco)(\/|$)/.test(ruta) ? '/manager/mas' : '/manager/hoy';
}
