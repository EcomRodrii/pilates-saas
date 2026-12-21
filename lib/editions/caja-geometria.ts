// La geometría de la caja de cada novedad (components/editions/caja.tsx). Un prisma de verdad proyectado en ortográfica:
// se giran sus esquinas y cada cara visible (frente, lado derecho y tapa) se dibuja en su propio plano con una matriz
// afín. Así las tres caras comparten exactamente sus aristas, y lo que va impreso en el frente (marca, nombre e icono)
// se inclina igual que el frente. Antes eran tres caras de CSS con esquinas redondeadas por separado y no encajaban.

/** Medidas en unidades del dibujo: el frente mide ANCHO × ALTO, la caja tiene FONDO de profundidad. */
export const ANCHO = 100;
export const ALTO = 112;
export const FONDO = 40;
/** Redondeo de las esquinas que dan al contorno; la esquina de dentro (frente, lado y tapa a la vez) va viva. */
export const RADIO = 6;

// El punto de vista: girada hacia la izquierda (se ve el lado derecho) y vista un poco desde arriba (se ve la tapa).
const GIRO = (-26 * Math.PI) / 180;
const INCLINACION = (16 * Math.PI) / 180;

export type V3 = readonly [number, number, number];
export interface Punto { x: number; y: number; z: number }

/** x a la derecha, y hacia arriba, z hacia quien mira. Devuelve coordenadas de SVG (y hacia abajo); z > 0 mira a quien mira. */
export function proyectar([x, y, z]: V3): Punto {
  const x1 = x * Math.cos(GIRO) + z * Math.sin(GIRO);
  const z1 = -x * Math.sin(GIRO) + z * Math.cos(GIRO);
  const y2 = y * Math.cos(INCLINACION) - z1 * Math.sin(INCLINACION);
  const z2 = y * Math.sin(INCLINACION) + z1 * Math.cos(INCLINACION);
  return { x: x1, y: -y2, z: z2 };
}

/** Una cara: su esquina superior izquierda, sus dos ejes (unitarios) y sus radios [sup-izq, sup-der, inf-der, inf-izq]. */
export interface Cara { origen: V3; u: V3; v: V3; ancho: number; alto: number; radios: readonly [number, number, number, number]; normal: V3 }

const W = ANCHO / 2, H = ALTO / 2, D = FONDO / 2;

export const CARAS = {
  // De izquierda a derecha y de arriba abajo, como se lee.
  frente: { origen: [-W, H, D], u: [1, 0, 0], v: [0, -1, 0], ancho: ANCHO, alto: ALTO, radios: [RADIO, 0, RADIO, RADIO], normal: [0, 0, 1] },
  // Del canto con el frente hacia atrás.
  lado: { origen: [W, H, D], u: [0, 0, -1], v: [0, -1, 0], ancho: FONDO, alto: ALTO, radios: [0, RADIO, RADIO, RADIO], normal: [1, 0, 0] },
  // De izquierda a derecha y de atrás hacia el frente.
  tapa: { origen: [-W, H, -D], u: [1, 0, 0], v: [0, 0, 1], ancho: ANCHO, alto: FONDO, radios: [RADIO, RADIO, 0, RADIO], normal: [0, 1, 0] },
} as const satisfies Record<string, Cara>;

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** La matriz SVG que lleva las coordenadas locales de la cara (u, v) a la pantalla. */
export function matriz(c: Cara): string {
  const o = proyectar(c.origen), a = proyectar(c.u), b = proyectar(c.v);
  return `matrix(${[a.x, a.y, b.x, b.y, o.x, o.y].map(r3).join(' ')})`;
}

/** Un rectángulo con un radio por esquina, en coordenadas locales de la cara. */
export function rectangulo(w: number, h: number, [si, sd, id, ii]: readonly [number, number, number, number]): string {
  const arco = (r: number, x: number, y: number) => (r ? `A${r} ${r} 0 0 1 ${x} ${y}` : `L${x} ${y}`);
  return [`M${si} 0`, `H${w - sd}`, arco(sd, w, sd), `V${h - id}`, arco(id, w - id, h), `H${ii}`, arco(ii, 0, h - ii), `V${si}`, arco(si, si, 0), 'Z'].join(' ');
}

/** Las 8 esquinas, para el encuadre. */
export const ESQUINAS: V3[] = [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [-1, 1].map((sz) => [sx * W, sy * H, sz * D] as V3)));

/** La sombra en el suelo: centrada bajo la base, algo desplazada hacia atrás y a la derecha. */
export const SOMBRA = (() => {
  const c = proyectar([W * 0.15, -H, -D * 0.4]);
  return { cx: r3(c.x), cy: r3(c.y + 2), rx: r3(ANCHO * 0.68), ry: r3(ANCHO * 0.13) };
})();

/** El encuadre del dibujo (la caja y su sombra, con un margen). */
export const VISTA = (() => {
  const p = ESQUINAS.map(proyectar);
  const x0 = Math.min(...p.map((q) => q.x), SOMBRA.cx - SOMBRA.rx) - 2;
  const x1 = Math.max(...p.map((q) => q.x), SOMBRA.cx + SOMBRA.rx) + 2;
  const y0 = Math.min(...p.map((q) => q.y)) - 2;
  const y1 = Math.max(...p.map((q) => q.y), SOMBRA.cy + SOMBRA.ry) + 2;
  return { x: r3(x0), y: r3(y0), w: r3(x1 - x0), h: r3(y1 - y0) };
})();
