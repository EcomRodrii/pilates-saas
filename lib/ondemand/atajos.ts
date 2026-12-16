// Atajos de On Demand calculados de lo que la app ya recibe (el servidor decidió qué puede ver): sin peticiones nuevas.
import type { ColeccionApp, VideoApp } from './catalogo.ts';

/** Lo que la alumna ha guardado, una vez cada vídeo, en el orden del catálogo. */
export function guardadosDe(colecciones: readonly ColeccionApp[]): Array<{ coleccionId: string; video: VideoApp }> {
  const vistos = new Map<string, { coleccionId: string; video: VideoApp }>();
  for (const c of colecciones) for (const v of c.videos) {
    if (v.favorito && !vistos.has(v.id)) vistos.set(v.id, { coleccionId: c.id, video: v });
  }
  return [...vistos.values()];
}

/** La clase por la que sigue un programa: la primera sin ver. `null` si lo ha terminado. */
export function siguienteDePrograma(p: Pick<ColeccionApp, 'videos'>): VideoApp | null {
  return p.videos.find((v) => !v.visto) ?? null;
}
