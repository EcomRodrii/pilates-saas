// «El de tu logo»: el color con más presencia del logo que acaba de subir, para proponerlo como color del estudio.
// Solo se propone; quien elige es la persona. La cuenta es pura (color-del-logo.test.ts); leer la imagen, del navegador.

/** Por debajo de esto no es un color de marca: es un borde suavizado o una mota. */
const MINIMO_PIXELES = 12;

/** De los píxeles RGBA, el color que más se repite sin contar lo transparente, los blancos, los negros ni los grises. */
export function colorConMasPresencia(rgba: ArrayLike<number>): string | null {
  const cubos = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b, a] = [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
    const max = Math.max(r, g, b);
    if (a < 200 || max - Math.min(r, g, b) < 28 || max < 40) continue;
    const clave = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const c = cubos.get(clave) ?? [0, 0, 0, 0];
    c[0] += r; c[1] += g; c[2] += b; c[3]++;
    cubos.set(clave, c);
  }
  const gana = [...cubos.values()].sort((x, y) => y[3] - x[3])[0];
  if (!gana || gana[3] <= MINIMO_PIXELES) return null;
  return `#${gana.slice(0, 3).map(v => Math.round(v / gana[3]).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** El del fichero que acaba de elegir (no el de la URL: el lienzo quedaría bloqueado por ser de otro dominio). `null` si no se puede. */
export async function colorDelLogo(file: File): Promise<string | null> {
  try {
    const imagen = await createImageBitmap(file);
    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = 40;
    const x = lienzo.getContext('2d');
    if (!x) return null;
    x.drawImage(imagen, 0, 0, 40, 40);
    imagen.close();
    return colorConMasPresencia(x.getImageData(0, 0, 40, 40).data);
  } catch {
    return null;
  }
}
