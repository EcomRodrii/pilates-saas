import { useId, type CSSProperties } from 'react';
import type { Caja as DatosCaja } from '@/lib/editions/2027/cajas';
import { ALTO, ANCHO, CARAS, SOMBRA, VISTA, matriz, rectangulo } from '@/lib/editions/caja-geometria';
import { ICONOS } from './iconos';

// La caja de una novedad: un prisma de verdad en SVG (lib/editions/caja-geometria.ts). Frente, lado y tapa comparten sus
// aristas; la tapa de la caja es una franja con su junta que da la vuelta al frente y al lado, y en el frente van
// impresos la marca, el nombre en versal y un icono de línea, inclinados con la cara. Decorativa: el nombre de verdad va
// en el texto de al lado. El tamaño lo da --s (ancho del frente).

const LIDO = 18; // alto de la franja de la tapa, en unidades del frente

export function Caja({ caja, tam, className, style }: { caja: DatosCaja; tam?: string; className?: string; style?: CSSProperties }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const I = ICONOS[caja.icono];
  const letras = Math.max(5, ...caja.etiqueta.map((l) => l.length));
  // Versal estrecha: cada letra ocupa ~0,5 em. Que la línea más larga quepa en 84 de los 100 de ancho.
  const cuerpo = Math.min(28, 84 / (letras * 0.5));
  const interlinea = cuerpo * 0.9;
  const bloque = interlinea * (caja.etiqueta.length - 1) + cuerpo * 0.72;
  const base = 48 - bloque / 2 + cuerpo * 0.72;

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
        <radialGradient id={`${id}-sombra`}>
          <stop offset="0" stopColor="#1b1033" stopOpacity="0.34" />
          <stop offset="1" stopColor="#1b1033" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-frente`} x1="0" y1="0" x2="0.55" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--a)' }} />
          <stop offset="1" style={{ stopColor: 'var(--b)' }} />
        </linearGradient>
        <radialGradient id={`${id}-brillo`} cx="0.18" cy="0.12" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-lado`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--b)' }} />
          <stop offset="1" style={{ stopColor: 'var(--c)' }} />
        </linearGradient>
        <linearGradient id={`${id}-tapa`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" style={{ stopColor: 'var(--a)' }} />
        </linearGradient>
      </defs>

      <ellipse cx={SOMBRA.cx} cy={SOMBRA.cy} rx={SOMBRA.rx} ry={SOMBRA.ry} fill={`url(#${id}-sombra)`} />

      {/* Tapa (arriba) */}
      <g transform={matriz(CARAS.tapa)}>
        <path d={rectangulo(CARAS.tapa.ancho, CARAS.tapa.alto, CARAS.tapa.radios)} fill={`url(#${id}-tapa)`} />
      </g>

      {/* Lado derecho: más oscuro, con la junta de la tapa a la misma altura que en el frente */}
      <g transform={matriz(CARAS.lado)}>
        <path d={rectangulo(CARAS.lado.ancho, CARAS.lado.alto, CARAS.lado.radios)} fill={`url(#${id}-lado)`} />
        <path d={`M0 ${LIDO} H${CARAS.lado.ancho}`} className="fe-caja-junta" />
        <path d={`M0 ${LIDO + 0.9} H${CARAS.lado.ancho}`} className="fe-caja-junta-luz" />
      </g>

      {/* Frente: la cara impresa */}
      <g transform={matriz(CARAS.frente)}>
        <path d={rectangulo(ANCHO, ALTO, CARAS.frente.radios)} fill={`url(#${id}-frente)`} />
        <path d={rectangulo(ANCHO, ALTO, CARAS.frente.radios)} fill={`url(#${id}-brillo)`} />
        <path d={`M0 ${LIDO} H${ANCHO}`} className="fe-caja-junta" />
        <path d={`M0 ${LIDO + 0.9} H${ANCHO}`} className="fe-caja-junta-luz" />
        {/* El canto que da a la luz: la arista de arriba y la de la derecha, un hilo claro */}
        <path d={`M${CARAS.frente.radios[0]} 0.5 H${ANCHO - 0.5} V${ALTO - CARAS.frente.radios[2]}`} className="fe-caja-arista" />
        <text x={ANCHO / 2} y={LIDO / 2 + 2.6} textAnchor="middle" className="fe-caja-marca">Tentare</text>
        <text textAnchor="middle" className="fe-caja-nombre" style={{ fontSize: cuerpo }}>
          {caja.etiqueta.map((l, i) => (
            <tspan key={l} x={ANCHO / 2} y={base + i * interlinea}>{l}</tspan>
          ))}
        </text>
        <I x={ANCHO / 2 - 12} y={ALTO - 34} width={24} height={24} strokeWidth={2.1} className="fe-caja-icono" />
      </g>
    </svg>
  );
}
