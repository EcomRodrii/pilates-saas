/** A partir de este ancho/alto el logo ya lleva el nombre escrito: no se repite debajo. */
export const PROPORCION_CON_NOMBRE = 2;

/**
 * ¿Es un trazo negro o gris oscuro sobre transparente? Sobre la foto no se leería: se pinta en blanco. Un logo de
 * color, claro o con fondo propio no se toca. `rgba` son los píxeles de una miniatura del logo.
 */
export function esTrazoNegro(rgba: ArrayLike<number>): boolean {
  let tinta = 0, huecos = 0, luz = 0, color = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) { huecos++; continue; }
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    tinta++;
    luz += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    color += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return tinta > 0 && huecos > (tinta + huecos) * 0.1 && luz / tinta < 0.35 && color / tinta < 30;
}
