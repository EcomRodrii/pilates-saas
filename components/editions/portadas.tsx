import { useId } from 'react';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { qrPathData } from '@/lib/qr-svg';

// Las portadas de los discos de Tentare Editions. Cada edición tiene su propio mundo, como un disco de verdad:
//   · 2027, «Conecta a tu cliente»: una constelación. Cientos de puntos (clientes) unidos por hilos de luz dibujan un
//     «27» enorme sobre azul noche; los más brillantes, en el degradado de la marca.
//   · Invierno 26, la primera: cristal escarchado. Un «250+» grabado en hielo, con escarcha y un reflejo que pasa.
// Todo es SVG generado en código (sin fotos ni IA) y determinista: el servidor y el navegador pintan lo mismo.
// El reverso: lo que trae, en versal, y un QR a la edición.

export interface DatosPortada {
  portada: 'invierno-26' | '2027';
  marca: string;
  periodo: string;
  /** El nombre de la edición, en la portada. */
  titulo: string;
  /** Una cifra para la pegatina («38 novedades»). */
  pegatina: string;
  /** Lo que trae, para el reverso. */
  reverso: string[];
  /** URL absoluta de la edición (el QR del reverso). */
  url: string;
}

/** Números pseudoaleatorios con semilla: la misma constelación en cada render. */
function azar(semilla: number) {
  let a = semilla;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 2027 · Constelación ────────────────────────────────────────────────────
// El «2» y el «7» como trazos (en un lienzo de 1000×1000); se recorren dejando un punto cada pocos píxeles.
const TRAZOS: [number, number][][] = [
  [[236, 342], [268, 272], [334, 232], [414, 230], [470, 270], [486, 338], [458, 408], [398, 480], [326, 560], [256, 640], [234, 690], [496, 690]],
  [[556, 262], [806, 262], [748, 360], [700, 458], [660, 560], [628, 690]],
];
const COLORES = ['#5fd4c4', '#8fb8f0', '#d9a3e6', '#f49ab8'];

interface Nodo { x: number; y: number; r: number; color?: string }

const CONSTELACION = (() => {
  const r = azar(2027);
  const nodos: Nodo[] = [];
  const hilos: [Nodo, Nodo][] = [];
  for (const trazo of TRAZOS) {
    let previo: Nodo | null = null;
    for (let i = 0; i < trazo.length - 1; i++) {
      const [x1, y1] = trazo[i];
      const [x2, y2] = trazo[i + 1];
      const pasos = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 24));
      for (let p = 0; p < pasos; p++) {
        const t = p / pasos;
        const brillante = r() < 0.2;
        const n: Nodo = {
          x: x1 + (x2 - x1) * t + (r() - 0.5) * 26,
          y: y1 + (y2 - y1) * t + (r() - 0.5) * 26,
          r: brillante ? 8 + r() * 6 : 3 + r() * 3.5,
          color: brillante ? COLORES[Math.floor(r() * COLORES.length)] : undefined,
        };
        if (previo) hilos.push([previo, n]);
        previo = n;
        nodos.push(n);
      }
    }
  }
  // Algún hilo de más entre vecinos, como en las constelaciones de verdad.
  for (let i = 0; i < nodos.length; i += 3) {
    const a = nodos[i];
    const b = nodos.find((n, j) => j > i + 3 && Math.hypot(n.x - a.x, n.y - a.y) < 70);
    if (b) hilos.push([a, b]);
  }
  const fondo: Nodo[] = Array.from({ length: 190 }, () => ({ x: r() * 1000, y: r() * 1000, r: 0.8 + r() * 1.8 }));
  return { nodos, hilos, fondo };
})();

function Constelacion({ d }: { d: DatosPortada }) {
  const id = useId().replace(/:/g, '');
  const { nodos, hilos, fondo } = CONSTELACION;
  return (
    <div className="fe-cub" data-portada="2027">
      <svg className="fe-cub-arte" viewBox="0 0 1000 1000" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id={`${id}-cielo`} cx="62%" cy="38%" r="80%">
            <stop offset="0" stopColor="#1d2a6b" />
            <stop offset="0.55" stopColor="#0b1033" />
            <stop offset="1" stopColor="#04050f" />
          </radialGradient>
          <linearGradient id={`${id}-hilo`} x1="0" y1="0" x2="1" y2="1">
            {COLORES.map((c, i) => <stop key={c} offset={i / (COLORES.length - 1)} stopColor={c} />)}
          </linearGradient>
          <filter id={`${id}-niebla`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="70" /></filter>
          <filter id={`${id}-brillo`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <rect width="1000" height="1000" fill={`url(#${id}-cielo)`} />
        {/* La nebulosa: el degradado de la marca, muy desenfocado, detrás de las estrellas. */}
        <g filter={`url(#${id}-niebla)`} opacity="0.5">
          <circle cx="300" cy="260" r="200" fill="#d9a3e6" />
          <circle cx="760" cy="560" r="230" fill="#5fd4c4" opacity="0.7" />
          <circle cx="560" cy="380" r="160" fill="#8fb8f0" />
        </g>
        {fondo.map((n, i) => <circle key={i} cx={n.x} cy={n.y} r={n.r} fill="#fff" opacity={0.15 + (i % 7) * 0.08} />)}
        <g transform="translate(500 400) scale(1.18) translate(-500 -460)">
        <g stroke={`url(#${id}-hilo)`} strokeWidth="6" opacity="0.35" filter={`url(#${id}-brillo)`}>
          {hilos.map(([a, b], i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
        </g>
        <g stroke={`url(#${id}-hilo)`} strokeWidth="2.2" opacity="0.95">
          {hilos.map(([a, b], i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
        </g>
        <g filter={`url(#${id}-brillo)`}>
          {nodos.map((n, i) => (
            <circle key={i} className={n.color ? 'fe-cub-astro' : undefined} style={{ animationDelay: `${(i % 9) * 0.45}s` }} cx={n.x} cy={n.y} r={n.r} fill={n.color ?? '#f4f1ff'} />
          ))}
        </g>
        </g>
      </svg>
      <p className="fe-cub-ceja">{d.marca} · {d.periodo}</p>
      <p className="fe-cub-nombre">{d.titulo}</p>
      <p className="fe-cub-pegatina"><span>{d.pegatina}</span></p>
    </div>
  );
}

// ── Invierno 26 · Cristal escarchado ───────────────────────────────────────
const CRISTALES = (() => {
  const r = azar(26);
  return Array.from({ length: 14 }, () => ({ x: r() * 1000, y: r() * 1000, s: 18 + r() * 70, g: r() * 60, o: 0.25 + r() * 0.5 }));
})();

function Cristal({ x, y, s, g, o }: { x: number; y: number; s: number; g: number; o: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${g}) scale(${s / 100})`} opacity={o} stroke="#fff" strokeWidth={3.2} strokeLinecap="round" fill="none">
      {[0, 60, 120].map((a) => (
        <g key={a} transform={`rotate(${a})`}>
          <path d="M0 -100 V100" />
          <path d="M0 -62 L-22 -84 M0 -62 L22 -84 M0 62 L-22 84 M0 62 L22 84 M0 -28 L-14 -42 M0 -28 L14 -42 M0 28 L-14 42 M0 28 L14 42" />
        </g>
      ))}
    </g>
  );
}

function Escarcha({ d }: { d: DatosPortada }) {
  const id = useId().replace(/:/g, '');
  return (
    <div className="fe-cub" data-portada="invierno-26">
      <svg className="fe-cub-arte" viewBox="0 0 1000 1000" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`${id}-hielo`} x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stopColor="#eaf6ff" />
            <stop offset="0.45" stopColor="#9cc7e8" />
            <stop offset="1" stopColor="#2f5f8f" />
          </linearGradient>
          <filter id={`${id}-escarcha`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="26" result="ruido" />
            <feColorMatrix in="ruido" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.1 -0.45" />
          </filter>
          <filter id={`${id}-grabado`} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="turbulence" baseFrequency="0.012" numOctaves="2" seed="4" result="t" />
            <feDisplacementMap in="SourceGraphic" in2="t" scale="10" result="d" />
            <feGaussianBlur in="d" stdDeviation="1.2" />
          </filter>
          <linearGradient id={`${id}-letra`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="1" stopColor="#d7ecff" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <rect width="1000" height="1000" fill={`url(#${id}-hielo)`} />
        <rect width="1000" height="1000" filter={`url(#${id}-escarcha)`} opacity="0.45" />
        {CRISTALES.map((c, i) => <Cristal key={i} {...c} />)}
        <g filter={`url(#${id}-grabado)`} className="fe-cub-grabado">
          {/* El relieve: una sombra azul abajo y una luz arriba, como letra grabada en el cristal. */}
          <text x="500" y="690" textAnchor="middle" fill="#1d4570" opacity="0.55" transform="translate(6 10)">250+</text>
          <text x="500" y="690" textAnchor="middle" fill={`url(#${id}-letra)`} stroke="#ffffff" strokeOpacity="0.8" strokeWidth="3">250+</text>
        </g>
      </svg>
      <span className="fe-cub-reflejo" aria-hidden="true" />
      <p className="fe-cub-ceja">{d.marca} · Nº 01</p>
      <p className="fe-cub-nombre">{d.titulo}</p>
      <p className="fe-cub-pie">{d.pegatina}</p>
    </div>
  );
}

export function PortadaFrente({ d }: { d: DatosPortada }) {
  return d.portada === '2027' ? <Constelacion d={d} /> : <Escarcha d={d} />;
}

export function PortadaReverso({ d }: { d: DatosPortada }) {
  const qr = qrPathData(d.url, { margen: 2 });
  return (
    <div className="fe-cub fe-cub-reverso" data-portada={d.portada}>
      <p className="fe-rev-lista">
        {d.reverso.map((r, i) => (
          <span key={r}>{r}{i < d.reverso.length - 1 ? <i aria-hidden="true"> ✱ </i> : null}</span>
        ))}
      </p>
      <div className="fe-rev-pie">
        <span className="fe-rev-firma">
          <span className="fe-rev-logo"><LogoTentare formato="isotipo" tinta="blanco" decorativo /></span>
          <span>{d.marca}<br />{d.periodo}</span>
        </span>
        <svg className="fe-rev-qr" viewBox={`0 0 ${qr.dim} ${qr.dim}`} role="img" aria-label={`Código QR a ${d.url}`}>
          <rect width={qr.dim} height={qr.dim} fill="#fff" />
          <path d={qr.path} fill="#0d0e0a" />
        </svg>
      </div>
    </div>
  );
}
