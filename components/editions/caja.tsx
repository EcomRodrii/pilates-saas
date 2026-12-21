import { useId, type CSSProperties } from 'react';
import type { Caja as DatosCaja } from '@/lib/editions/2027/cajas';
import { ALTO, ANCHO, FRENTE, GIRO_REPOSO, VISTA, placa } from '@/lib/editions/caja-geometria';
import { ICONOS } from './iconos';

// La caja de una novedad, como los objetos de Shopify Editions: una placa gruesa con las esquinas muy redondeadas
// (lib/editions/caja-geometria.ts). En el frente, la marca, el nombre en versal blanca con contorno y una ilustración de
// línea: el icono en un disco, con su órbita y dos destellos. Decorativa: el nombre de verdad va en el texto de al lado.
// El tamaño lo da --s (ancho del frente); `giro` la gira sobre su eje vertical (caja-giratoria.tsx la mueve con el scroll).

function Destello({ x, y, r }: { x: number; y: number; r: number }) {
  return <path d={`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`} className="fe-caja-destello" />;
}

export function Caja({ caja, tam, giro = GIRO_REPOSO, className, style }: { caja: DatosCaja; tam?: string; giro?: number; className?: string; style?: CSSProperties }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const I = ICONOS[caja.icono];
  const p = placa(giro);
  const letras = Math.max(4, ...caja.etiqueta.map((l) => l.length));
  // Versal estrecha: ~0,5 em por letra. La línea más larga cabe en 78 de los 100 de ancho.
  const cuerpo = Math.min(30, 78 / (letras * 0.5));
  const interlinea = cuerpo * 0.88;
  const base = 22 + cuerpo * 0.74;
  const finNombre = base + interlinea * (caja.etiqueta.length - 1);
  // La ilustración, centrada en lo que queda por debajo del nombre.
  const cy = (finNombre + 8 + ALTO - 12) / 2;

  return (
    <svg
      className={`fe-caja ${className ?? ''}`}
      data-tono={caja.tono}
      viewBox={`${VISTA.x} ${VISTA.y} ${VISTA.w} ${VISTA.h}`}
      style={{ ...(tam ? { '--s': tam } : null), width: `calc(var(--s) * ${(VISTA.w / ANCHO).toFixed(3)})`, aspectRatio: `${VISTA.w} / ${VISTA.h}`, ...style } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${id}-s`}>
          <stop offset="0" stopColor="#140b2b" stopOpacity="0.3" />
          <stop offset="1" stopColor="#140b2b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-c`} gradientUnits="userSpaceOnUse" x1={p.luz.x1} y1={p.luz.y1} x2={p.luz.x2} y2={p.luz.y2}>
          <stop offset="0" style={{ stopColor: 'var(--b)' }} />
          <stop offset="1" style={{ stopColor: 'var(--c)' }} />
        </linearGradient>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--a)' }} />
          <stop offset="1" style={{ stopColor: 'var(--b)' }} />
        </linearGradient>
        <radialGradient id={`${id}-b`} cx="0.2" cy="0.08" r="0.8">
          <stop offset="0" stopColor="#fff" stopOpacity="0.65" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx={p.sombra.cx} cy={p.sombra.cy} rx={p.sombra.rx} ry={p.sombra.ry} fill={`url(#${id}-s)`} />
      <path d={p.canto} fill={`url(#${id}-c)`} />

      <g transform={p.matriz}>
        <path d={FRENTE} fill={`url(#${id}-f)`} />
        <path d={FRENTE} fill={`url(#${id}-b)`} />
        <path d={FRENTE} className="fe-caja-filo" />
        <text x={ANCHO / 2} y={14.5} textAnchor="middle" className="fe-caja-marca">Tentare</text>
        <text textAnchor="middle" className="fe-caja-nombre" style={{ fontSize: cuerpo }}>
          {caja.etiqueta.map((l, i) => <tspan key={l} x={ANCHO / 2} y={base + i * interlinea}>{l}</tspan>)}
        </text>
        <ellipse cx={ANCHO / 2} cy={cy} rx={33} ry={11} transform={`rotate(-18 ${ANCHO / 2} ${cy})`} className="fe-caja-orbita" />
        <circle cx={ANCHO / 2} cy={cy} r={15} className="fe-caja-disco" />
        <I x={ANCHO / 2 - 10} y={cy - 10} width={20} height={20} strokeWidth={2.2} className="fe-caja-icono" />
        <Destello x={ANCHO / 2 - 30} y={cy - 12} r={4} />
        <Destello x={ANCHO / 2 + 31} y={cy + 9} r={3} />
      </g>
    </svg>
  );
}
