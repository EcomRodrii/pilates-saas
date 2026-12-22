import { useId } from 'react';
import { LogoEdicion } from './logo-edicion';
import { qrPathData } from '@/lib/qr-svg';

// Las portadas de los discos de Tentare Editions. Cada edición tiene su propio mundo, como un disco de verdad:
//   · 2027, «Conecta a tu cliente»: una constelación. Estrellas (clientes) unidas por hilos de luz dibujan un «27» sobre
//     una nebulosa; imagen del fundador, con el nombre y la pegatina encima.
//   · Invierno 26, la primera: cristal escarchado. Un «250+» grabado en hielo, con escarcha y un reflejo que pasa.
// Invierno 26 es SVG generado en código y determinista: el servidor y el navegador pintan lo mismo.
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
  /** El logo de la edición, en la firma del reverso. */
  logo: string;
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
// La imagen la generó el fundador (original en brand/editions/2027/originales/discos/); vive bajo /editions/2027, así que
// la puerta la guarda igual que la edición.
function Constelacion({ d }: { d: DatosPortada }) {
  return (
    <div className="fe-cub" data-portada="2027">
      {/* eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizada en dos anchos; decorativa */}
      <img className="fe-cub-arte" src="/editions/2027/disco-1024.webp" srcSet="/editions/2027/disco-600.webp 600w, /editions/2027/disco-1024.webp 1024w" sizes="(min-width: 900px) 600px, 80vw" alt="" decoding="async" />
      <span className="fe-cub-velo" aria-hidden="true" />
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
          <span className="fe-rev-logo"><LogoEdicion src={d.logo} /></span>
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
