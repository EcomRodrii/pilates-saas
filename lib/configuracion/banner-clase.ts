// El banner de un tipo de clase: la imagen ancha que se ve al abrir la clase. Se pide de 1600 × 900 px (16:9); se acepta
// cualquier imagen 16:9 que no sea más pequeña, y se rechaza la que se recortaría o se vería borrosa.

export const BANNER_ANCHO = 1600;
export const BANNER_ALTO = 900;
export const BANNER_TEXTO = `${BANNER_ANCHO} × ${BANNER_ALTO} px`;
// 16:9 con un 2 % de holgura: una exportación que cae en 1599 × 900 no debe rechazarse.
const TOLERANCIA = 0.02;

/** `null` si vale; si no, lo que hay que decirle al estudio. */
export function evaluarMedidasBanner(ancho: number, alto: number): string | null {
  if (!(ancho > 0) || !(alto > 0)) return 'No se ha podido leer la imagen.';
  const razon = ancho / alto;
  const ideal = BANNER_ANCHO / BANNER_ALTO;
  if (Math.abs(razon - ideal) / ideal > TOLERANCIA) {
    return `El banner tiene que ser de ${BANNER_TEXTO} (formato 16:9). Esta imagen mide ${ancho} × ${alto} px.`;
  }
  if (ancho < BANNER_ANCHO * (1 - TOLERANCIA)) {
    return `El banner es demasiado pequeño: tiene que medir ${BANNER_TEXTO} (o más grande en 16:9). Esta imagen mide ${ancho} × ${alto} px.`;
  }
  return null;
}

/** Lee las medidas del archivo en el navegador y las valida. */
export async function validarArchivoBanner(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return 'Elige un archivo de imagen';
  if (file.size > 5 * 1024 * 1024) return 'La imagen no puede superar 5 MB';
  const url = URL.createObjectURL(file);
  try {
    const medidas = await new Promise<{ w: number; h: number }>((ok, ko) => {
      const img = new Image();
      img.onload = () => ok({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => ko(new Error('imagen ilegible'));
      img.src = url;
    });
    return evaluarMedidasBanner(medidas.w, medidas.h);
  } catch {
    return 'No se ha podido leer la imagen. Prueba con un JPG, PNG o WebP.';
  } finally {
    URL.revokeObjectURL(url);
  }
}
