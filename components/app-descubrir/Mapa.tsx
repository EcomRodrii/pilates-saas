'use client';

// El mapa de «Descubrir», dibujado: sin proveedor, sin clave y sin pedir la ubicación.
// Un pin por provincia (la del código postal del estudio), no la calle exacta.
import { PROVINCIAS } from '@/lib/geo/provincias';
import type { EstudioDescubrir } from '@/lib/descubrir/modelo';

type Punto = readonly [number, number];

// [longitud, latitud] de la capital de cada provincia. Canarias va en un recuadro bajo Portugal.
const CANARIAS: Punto = [-8.5, 36.15];
const CAPITALES: Record<string, Punto> = {
  '01': [-2.67, 42.85], '02': [-1.86, 38.99], '03': [-0.48, 38.35], '04': [-2.46, 36.84], '05': [-4.7, 40.66],
  '06': [-6.97, 38.88], '07': [2.65, 39.57], '08': [2.17, 41.38], '09': [-3.7, 42.34], '10': [-6.37, 39.47],
  '11': [-6.29, 36.53], '12': [-0.04, 39.99], '13': [-3.93, 38.98], '14': [-4.78, 37.89], '15': [-8.4, 43.36],
  '16': [-2.13, 40.07], '17': [2.82, 41.98], '18': [-3.6, 37.18], '19': [-3.17, 40.63], '20': [-1.98, 43.32],
  '21': [-6.94, 37.26], '22': [-0.41, 42.14], '23': [-3.79, 37.77], '24': [-5.57, 42.6], '25': [0.62, 41.62],
  '26': [-2.45, 42.47], '27': [-7.56, 43.01], '28': [-3.7, 40.42], '29': [-4.42, 36.72], '30': [-1.13, 37.98],
  '31': [-1.64, 42.81], '32': [-7.86, 42.34], '33': [-5.85, 43.36], '34': [-4.53, 42.01], '35': CANARIAS,
  '36': [-8.65, 42.43], '37': [-5.66, 40.96], '38': CANARIAS, '39': [-3.8, 43.46], '40': [-4.12, 40.95],
  '41': [-5.98, 37.39], '42': [-2.47, 41.76], '43': [1.25, 41.12], '44': [-1.11, 40.34], '45': [-4.02, 39.86],
  '46': [-0.38, 39.47], '47': [-4.72, 41.65], '48': [-2.93, 43.26], '49': [-5.75, 41.5], '50': [-0.88, 41.65],
  '51': [-5.32, 35.89], '52': [-2.94, 35.29],
};

const COSTA: Punto[] = [[-8.9, 41.9], [-9.3, 42.9], [-8.2, 43.5], [-7, 43.6], [-5.8, 43.65], [-4.5, 43.4], [-3, 43.45], [-1.8, 43.4], [-1.4, 43.05], [0.7, 42.7], [1.7, 42.5], [3.2, 42.45], [3.2, 41.9], [2.2, 41.35], [1, 41.05], [0.6, 40.6], [0, 39.9], [-0.3, 39.4], [0.2, 38.75], [-0.5, 38.3], [-0.7, 37.6], [-1.6, 37.35], [-2.2, 36.75], [-3.5, 36.72], [-4.4, 36.7], [-5.35, 36.1], [-6, 36.2], [-6.4, 36.8], [-7.4, 37.2], [-7.5, 37.6], [-7, 38.2], [-7.3, 38.5], [-7, 39.1], [-7.5, 39.65], [-6.9, 40], [-6.8, 40.85], [-6.2, 41.55], [-6.6, 41.95], [-8.2, 41.9]];
const FUERA: Punto[][] = [
  [[-1.4, 43.05], [0.7, 42.7], [1.7, 42.5], [3.2, 42.45], [4.9, 43.4], [5.5, 44.6], [-1.8, 44.6], [-1.8, 43.4]],
  [[-5.9, 35.8], [-5.3, 35.9], [-2, 35.1], [1, 36.4], [5, 36.9], [5, 34.5], [-7, 34.5]],
  [[-8.9, 41.9], [-8.2, 41.9], [-6.6, 41.95], [-6.2, 41.55], [-6.8, 40.85], [-6.9, 40], [-7.5, 39.65], [-7, 39.1], [-7.3, 38.5], [-7, 38.2], [-7.5, 37.6], [-7.4, 37.2], [-8.9, 37], [-8.8, 38.5], [-9.5, 38.75], [-8.9, 40.1], [-8.65, 41.1]],
];
const ISLAS: Punto[][] = [
  [[2.35, 39.6], [2.8, 39.95], [3.4, 39.75], [3.25, 39.3], [2.7, 39.55]],
  [[1.2, 38.95], [1.6, 39.1], [1.55, 38.85]],
  [[3.8, 40.05], [4.3, 39.95], [4.25, 39.8], [3.85, 39.9]],
];

const ANCHO = 390;
const ALTO = 320;
const [LON0, LON1, LAT0, LAT1] = [-9.6, 4.6, 35.8, 44];
const K = Math.min((ANCHO - 12) / ((LON1 - LON0) * 0.766), (ALTO - 12) / (LAT1 - LAT0));
const OX = (ANCHO - (LON1 - LON0) * 0.766 * K) / 2;
const OY = (ALTO - (LAT1 - LAT0) * K) / 2;
const xy = ([lon, lat]: Punto): Punto => [OX + (lon - LON0) * 0.766 * K, OY + (LAT1 - lat) * K];
const puntos = (p: Punto[]) => p.map((c) => xy(c).map((n) => n.toFixed(1)).join(',')).join(' ');

/** El nombre corto que cabe en un pin. */
const nombrePin = (provincia: string) =>
  provincia === '35' || provincia === '38' ? 'Canarias' : provincia === '07' ? 'Baleares' : PROVINCIAS[provincia].nombre;

export function Mapa({ estudios, elegida, onElegir }: {
  estudios: readonly EstudioDescubrir[];
  elegida: string | null;
  onElegir?: (provincia: string) => void;
}) {
  const cuantos = new Map<string, number>();
  for (const e of estudios) if (e.provincia) cuantos.set(e.provincia, (cuantos.get(e.provincia) ?? 0) + 1);
  const orden = [...cuantos.entries()].sort((a, b) => b[1] - a[1]);
  // Con nombre, la elegida y las tres con más; el resto, un punto: si no, se tapan.
  const conNombre = new Set([...(elegida ? [elegida] : []), ...orden.slice(0, 3).map(([p]) => p)]);

  return (
    <div className="dsc-mapa">
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} aria-hidden>
        {FUERA.map((p, i) => <polygon key={i} className="dsc-fuera" points={puntos(p)} />)}
        {[COSTA, ...ISLAS].map((p, i) => <polygon key={i} className="dsc-tierra" points={puntos(p)} />)}
      </svg>
      {orden.map(([provincia, n]) => {
        const [x, y] = xy(CAPITALES[provincia]);
        const pin = conNombre.has(provincia);
        const etiqueta = `${nombrePin(provincia)}: ${n} ${n === 1 ? 'estudio' : 'estudios'}`;
        return (
          <button
            key={provincia}
            type="button"
            className={pin ? `dsc-pin${provincia === elegida ? ' dsc-on' : ''}` : 'dsc-punto'}
            style={{ left: `${(Math.min(Math.max(x, 52), ANCHO - 52) / ANCHO) * 100}%`, top: `${(y / ALTO) * 100}%` }}
            aria-label={etiqueta}
            aria-pressed={provincia === elegida}
            onClick={() => onElegir?.(provincia)}
          >
            {pin ? <>{nombrePin(provincia)}<b>{n}</b></> : <i />}
          </button>
        );
      })}
    </div>
  );
}
