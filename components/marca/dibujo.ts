// Cómo se pinta la marca, en una sola función. La usan <LogoTentare>, el
// certificado (que no puede importar un componente de cliente) y los SVG del kit
// (scripts/generar-kit-marca.mjs). Sin React a propósito.

import {
  CAJA_PALABRA, CAJA_SIMBOLO, DEGRADADOS, HUECO_2, NOMBRE_PRODUCTO, PALABRA, SILUETA, SIMBOLO,
} from './trazados.ts';

/** `palabra`: solo el nombre en curvas, sin el símbolo (portadas donde el símbolo va aparte o no va). */
export type FormatoMarca = 'isotipo' | 'horizontal' | 'vertical' | 'palabra';
/** `manager` es el `color` de Tentare Manager: el mismo símbolo en verde azulado. */
export type TintaMarca = 'auto' | 'color' | 'negativo' | 'tinta' | 'blanco' | 'manager';
export type ProductoMarca = 'core' | 'manager' | 'network';

export const TINTA_LOGO = '#060815';
export const NEGRO = '#0B0B0F';

type Acabado = 'rosa' | 'blanco' | 'negro' | 'verde';

/** Cada tinta: acabado del símbolo y color de la palabra. En `auto` el color lo
 *  pone globals.css (.marca-auto), para que el modo oscuro pueda cambiarlo. */
const TINTAS: Record<TintaMarca, { acabado: Acabado; palabra: string; producto: string }> = {
  auto: { acabado: 'rosa', palabra: 'var(--marca-solido)', producto: 'var(--marca-producto)' },
  color: { acabado: 'rosa', palabra: TINTA_LOGO, producto: '#5C5966' },
  negativo: { acabado: 'rosa', palabra: '#FFFFFF', producto: '#B9B6C2' },
  tinta: { acabado: 'negro', palabra: NEGRO, producto: '#5C5966' },
  blanco: { acabado: 'blanco', palabra: '#FFFFFF', producto: '#FFFFFF' },
  manager: { acabado: 'verde', palabra: TINTA_LOGO, producto: '#5C5966' },
};

const gris = (luz: number, v: number) => [luz, v - 1, v - 1, Math.min(255, v + 3)];

// El blanco, el negro y el verde con volumen son los MISMOS degradados del rosa, con cada
// parada llevada a otro color según su luminosidad: [luminosidad, r, g, b].
const RAMPAS: Record<Exclude<Acabado, 'rosa'>, number[][]> = {
  blanco: [gris(0, 92), gris(48, 128), gris(66, 160), gris(80, 204), gris(92, 232), gris(112, 244), gris(150, 252), gris(255, 255)],
  negro: [gris(0, 112), gris(48, 98), gris(66, 70), gris(80, 36), gris(92, 17), gris(112, 20), gris(150, 40), gris(200, 58), gris(255, 70)],
  verde: [[0, 0, 48, 46], [36, 0, 62, 60], [48, 0, 76, 73], [66, 0, 104, 98], [80, 0, 134, 126], [92, 2, 158, 148], [112, 14, 182, 170], [150, 62, 212, 198], [190, 132, 234, 222], [255, 224, 255, 250]],
};

function aRampa(hex: string, rampa: number[][]): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luz = 0.299 * r + 0.587 * g + 0.114 * b;
  const k = Math.max(0, rampa.findIndex((p) => p[0] >= luz));
  const a = rampa[Math.max(0, k - 1)];
  const z = rampa[k];
  const t = z[0] === a[0] ? 1 : (luz - a[0]) / (z[0] - a[0]);
  return '#' + [1, 2, 3]
    .map((i) => Math.max(0, Math.round(a[i] + t * (z[i] - a[i]))).toString(16).padStart(2, '0'))
    .join('');
}

const [sx, sy, sw, sh] = CAJA_SIMBOLO;
const [wx, wy, ww, wh] = CAJA_PALABRA;
/** En horizontal la palabra va a la derecha del símbolo, ampliada. */
const ESCALA_H = 1.7;
const HUECO_H = 84;
const ANCHO_H = sw + HUECO_H + ww * ESCALA_H;
const ALTO_V = wy + wh - sy;
const ALTO_PRODUCTO = 80;

/** viewBox ceñido al dibujo, para que `alto` mida el logo y no aire. */
export function encuadre(formato: FormatoMarca, producto?: ProductoMarca): [number, number, number, number] {
  if (formato === 'isotipo') return [sx, sy, sw, sh];
  if (formato === 'palabra') return [wx, wy, ww, wh];
  const extra = producto ? ALTO_PRODUCTO + 30 : 0;
  if (formato === 'horizontal') return [sx, sy, ANCHO_H, sh + extra];
  return [wx, sy, ww, ALTO_V + extra];
}

/** El contenido del <svg>. `uid` hace únicos los ids de los degradados: dos
 *  logos en la misma página no pueden compartirlos. */
export function dibujoMarca({ formato, tinta, producto, uid, barrido = false }: {
  formato: FormatoMarca;
  tinta: TintaMarca;
  producto?: ProductoMarca;
  uid: string;
  barrido?: boolean;
}): string {
  const t = TINTAS[tinta];
  let defs = DEGRADADOS;
  if (t.acabado !== 'rosa') {
    const rampa = RAMPAS[t.acabado];
    defs = defs.replace(/stop-color="(#[0-9a-fA-F]{6})"/g, (_, c: string) => `stop-color="${aRampa(c, rampa)}"`);
  }
  defs = defs.replaceAll(' id="', ` id="${uid}-`);
  let piezas = SIMBOLO.replaceAll('url(#', `url(#${uid}-`);
  if (t.acabado === 'negro') {
    piezas = `<path d="${HUECO_2}" fill="#19181d" stroke="#19181d" stroke-width="2.4"/>${piezas}`;
  }

  let luz = '';
  if (barrido) {
    defs += `<linearGradient id="${uid}-luz" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`
      + `<clipPath id="${uid}-recorte">${SILUETA.map((d) => `<path d="${d}"/>`).join('')}</clipPath>`;
    // El rectángulo arranca fuera del símbolo: sin ratón encima no se ve.
    luz = `<g clip-path="url(#${uid}-recorte)"><rect class="t-brillo" x="${sx - 260}" y="${sy}" width="220" height="${sh}" fill="url(#${uid}-luz)"/></g>`;
  }

  const palabra = `<g class="t-palabra" fill="${t.palabra}">${PALABRA.map((d) => `<path fill-rule="evenodd" d="${d}"/>`).join('')}</g>`;
  if (formato === 'palabra') return `<defs>${defs}</defs>${palabra}`;
  let cuerpo = `<g class="t-marca">${piezas}${luz}</g>`;
  const xPalabraH = sx + sw + HUECO_H;
  if (formato === 'vertical') cuerpo += palabra;
  if (formato === 'horizontal') {
    cuerpo += `<g transform="translate(${xPalabraH} ${sy + (sh - wh * ESCALA_H) / 2 - 6}) scale(${ESCALA_H}) translate(${-wx} ${-wy})">${palabra}</g>`;
  }
  if (producto && formato !== 'isotipo') {
    const { d, caja } = NOMBRE_PRODUCTO[producto];
    const escala = ALTO_PRODUCTO / caja[3];
    const x = formato === 'horizontal' ? xPalabraH : wx + (ww - caja[2] * escala) / 2;
    const y = (formato === 'horizontal' ? sy + sh : sy + ALTO_V) + 25;
    cuerpo += `<path class="t-producto" fill="${t.producto}" transform="translate(${x} ${y}) scale(${escala}) translate(${-caja[0]} ${-caja[1]})" d="${d}"/>`;
  }
  return `<defs>${defs}</defs>${cuerpo}`;
}

/** Un SVG completo y autónomo (certificado, kit de marca). */
export function svgMarca(
  formato: FormatoMarca,
  tinta: Exclude<TintaMarca, 'auto'>,
  producto?: ProductoMarca,
  uid = `tentare-${formato}-${tinta}`,
): string {
  const caja = encuadre(formato, producto);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(caja[2])}" height="${Math.round(caja[3])}" viewBox="${caja.join(' ')}" role="img" aria-label="Tentare">${dibujoMarca({ formato, tinta, producto, uid })}</svg>`;
}
