import type { CSSProperties } from 'react';

export const FONDO_VISTA_MOVIL: CSSProperties = {
  backgroundImage: 'linear-gradient(140deg, color-mix(in srgb, var(--t-blue-500) 88%, white), color-mix(in srgb, var(--t-magenta-500) 72%, white))',
};

const HEX_MARCA = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * El mismo panel, pero en el color de SU marca: quien edita su app no tiene que ver el azul
 * y el magenta del logo de Tentare detrás de un móvil que ya sale en su color (un estudio
 * lo tomó por «mi app ahora sale azul»). Sin un color válido, el de siempre.
 */
export function fondoVistaMovil(color?: string | null): CSSProperties {
  if (!color || !HEX_MARCA.test(color)) return FONDO_VISTA_MOVIL;
  return {
    backgroundImage: `linear-gradient(140deg, color-mix(in srgb, ${color} 86%, white), color-mix(in srgb, ${color} 48%, white))`,
  };
}
