// La geometría de la caja de cada novedad (components/editions/caja.tsx): una placa gruesa con las esquinas muy
// redondeadas, como los objetos de Shopify Editions. Se proyecta en ortográfica: el frente es un rectángulo redondeado
// que se dibuja en su propio plano con una matriz afín (lo impreso se inclina con él), y el canto es el contorno
// exterior (envolvente convexa) del frente y de la cara de atrás, así que sigue las esquinas redondeadas sin juntas.

/** Medidas en unidades del dibujo: el frente mide ANCHO × ALTO, la placa tiene GROSOR. */
export const ANCHO = 100;
export const ALTO = 124;
export const GROSOR = 26;
export const RADIO = 24;

/** El ángulo de reposo: girada para enseñar el canto izquierdo, vista apenas desde arriba. */
export const GIRO_REPOSO = 26;
export const INCLINACION = 6;
/** Hasta dónde gira con el scroll, a cada lado. */
export const GIRO_MAX = 42;

export type V3 = readonly [number, number, number];
export interface Punto { x: number; y: number; z: number }

const rad = (g: number) => (g * Math.PI) / 180;

/** x a la derecha, y hacia arriba, z hacia quien mira; giro y alrededor del eje vertical, en grados. Salida en SVG (y abajo). */
export function proyectar([x, y, z]: V3, giro = GIRO_REPOSO, inclinacion = INCLINACION): Punto {
  const g = rad(giro), i = rad(inclinacion);
  const x1 = x * Math.cos(g) + z * Math.sin(g);
  const z1 = -x * Math.sin(g) + z * Math.cos(g);
  const y2 = y * Math.cos(i) - z1 * Math.sin(i);
  const z2 = y * Math.sin(i) + z1 * Math.cos(i);
  return { x: x1, y: -y2, z: z2 };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** El contorno del frente en coordenadas locales (u a la derecha, v hacia abajo), muestreado. */
function contorno(pasos = 10): [number, number][] {
  const esquinas: [number, number, number][] = [
    [ANCHO - RADIO, RADIO, -90], [ANCHO - RADIO, ALTO - RADIO, 0], [RADIO, ALTO - RADIO, 90], [RADIO, RADIO, 180],
  ];
  return esquinas.flatMap(([cx, cy, a0]) =>
    Array.from({ length: pasos + 1 }, (_, k) => {
      const a = rad(a0 + (90 * k) / pasos);
      return [cx + RADIO * Math.cos(a), cy + RADIO * Math.sin(a)] as [number, number];
    }),
  );
}

/** Un punto del frente (z = +GROSOR/2) o de la cara de atrás (z = -GROSOR/2), en 3D. */
const enCara = ([u, v]: [number, number], delante: boolean): V3 => [u - ANCHO / 2, ALTO / 2 - v, delante ? GROSOR / 2 : -GROSOR / 2];

/** Envolvente convexa (cadena monótona). */
function envolvente(p: { x: number; y: number }[]) {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  const cruz = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const abajo: typeof s = [], arriba: typeof s = [];
  for (const q of s) { while (abajo.length > 1 && cruz(abajo[abajo.length - 2], abajo[abajo.length - 1], q) <= 0) abajo.pop(); abajo.push(q); }
  for (const q of [...s].reverse()) { while (arriba.length > 1 && cruz(arriba[arriba.length - 2], arriba[arriba.length - 1], q) <= 0) arriba.pop(); arriba.push(q); }
  return [...abajo.slice(0, -1), ...arriba.slice(0, -1)];
}

/** El frente como trazado SVG en sus coordenadas locales. */
export const FRENTE = `M${RADIO} 0H${ANCHO - RADIO}A${RADIO} ${RADIO} 0 0 1 ${ANCHO} ${RADIO}V${ALTO - RADIO}A${RADIO} ${RADIO} 0 0 1 ${ANCHO - RADIO} ${ALTO}H${RADIO}A${RADIO} ${RADIO} 0 0 1 0 ${ALTO - RADIO}V${RADIO}A${RADIO} ${RADIO} 0 0 1 ${RADIO} 0Z`;

export interface Placa {
  /** El canto: la silueta entera de la placa, que el frente tapa salvo por el lado que se ve. */
  canto: string;
  /** Matriz SVG del plano del frente (de u, v locales a la pantalla). */
  matriz: string;
  /** Hacia dónde se oscurece el canto: del borde del frente hacia atrás. */
  luz: { x1: number; y1: number; x2: number; y2: number };
  sombra: { cx: number; cy: number; rx: number; ry: number };
}

export function placa(giro = GIRO_REPOSO, inclinacion = INCLINACION): Placa {
  const p = (q: V3) => proyectar(q, giro, inclinacion);
  const pts = contorno().flatMap((c) => [p(enCara(c, true)), p(enCara(c, false))]);
  const casco = envolvente(pts);
  const canto = `M${casco.map((q) => `${r2(q.x)} ${r2(q.y)}`).join('L')}Z`;
  const o = p([-ANCHO / 2, ALTO / 2, GROSOR / 2]), eu = p([1, 0, 0]), ev = p([0, -1, 0]);
  const matriz = `matrix(${[eu.x, eu.y, ev.x, ev.y, o.x, o.y].map((n) => Math.round(n * 1000) / 1000).join(' ')})`;
  // El degradado del canto va del centro del frente al de la cara de atrás.
  const cf = p([0, 0, GROSOR / 2]), ca = p([0, 0, -GROSOR / 2]);
  const largo = Math.hypot(ca.x - cf.x, ca.y - cf.y) || 1;
  const k = (ANCHO / 2) / largo;
  const luz = { x1: r2(cf.x), y1: r2(cf.y), x2: r2(cf.x + (ca.x - cf.x) * k), y2: r2(cf.y + (ca.y - cf.y) * k) };
  const base = p([0, -ALTO / 2, 0]);
  const sombra = { cx: r2(base.x), cy: r2(base.y + 10), rx: r2(ANCHO * 0.62), ry: r2(ANCHO * 0.09) };
  return { canto, matriz, luz, sombra };
}

/** El encuadre fijo: cabe la placa en cualquier giro hasta GIRO_MAX, y su sombra. */
export const VISTA = (() => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let g = -GIRO_MAX; g <= GIRO_MAX; g += 2) {
    for (const c of contorno(6)) for (const d of [true, false]) {
      const q = proyectar(enCara(c, d), g);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
  }
  const s = placa().sombra;
  y1 = Math.max(y1, s.cy + s.ry);
  x0 = Math.min(x0, s.cx - s.rx); x1 = Math.max(x1, s.cx + s.rx);
  return { x: r2(x0 - 2), y: r2(y0 - 2), w: r2(x1 - x0 + 4), h: r2(y1 - y0 + 4) };
})();

export { envolvente as _envolvente, contorno as _contorno, enCara as _enCara };
