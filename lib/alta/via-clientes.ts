// A qué pantalla lleva «Trae a tus clientes» del panel. El alta ya no pregunta cómo los trae (27-dic-2026): vale lo que
// diga su programa anterior y, para quien lo contestó antes, lo que dejó guardado en este navegador.

import { origenDeSoftware, viaRecomendada, type Via } from './bienvenida-nueva.ts';

const clave = (studioId: string) => `tentare-alta-via:${studioId}`;
const VIAS: readonly Via[] = ['programa', 'magia', 'plantilla'];

/** La plantilla se sube en Clientes › Importar; un archivo de otro programa o un Excel, en la Migración Mágica. */
export function rutaDeVia(via: Via | null): '/migracion' | '/clientas/importar' {
  return via === 'plantilla' ? '/clientas/importar' : '/migracion';
}

export function viaElegida(studioId: string, softwareAnterior: string | null | undefined): Via | null {
  const suya = viaRecomendada(origenDeSoftware(softwareAnterior)?.origen ?? null);
  try {
    const v = window.localStorage.getItem(clave(studioId)) as Via | null;
    return v && VIAS.includes(v) ? v : suya;
  } catch {
    return suya;
  }
}
