import type { CSSProperties } from 'react';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { qrPathData } from '@/lib/qr-svg';
import type { Caja as DatosCaja } from '@/lib/editions/2027/cajas';
import { Caja } from './caja';

// Las portadas de los discos de Tentare Editions: un cuadrado con el nombre de la edición en versal arriba y sus
// novedades como cajas 3D debajo; el reverso, la lista de lo que trae en versal y un QR a la edición. Cada edición pinta
// su propio color (data-portada); la composición es la misma.

export interface DatosPortada {
  portada: 'invierno-26' | '2027';
  marca: string;
  periodo: string;
  /** El nombre grande de la portada. */
  titulo: string;
  /** Las cajas del frente, en el orden de SITIOS. */
  cajas: DatosCaja[];
  /** Lo que trae, para el reverso. */
  reverso: string[];
  /** URL absoluta de la edición (el QR del reverso). */
  url: string;
}

/** Dónde va cada caja en el frente (en % del lado): izquierda, arriba y tamaño. De atrás hacia delante. */
const SITIOS: { x: number; y: number; s: number }[] = [
  { x: 33, y: 17, s: 21 },
  { x: 59, y: 21, s: 21 },
  { x: 4, y: 25, s: 23 },
  { x: 75, y: 38, s: 19 },
  { x: 10, y: 56, s: 23 },
  { x: 39, y: 47, s: 25 },
  { x: 67, y: 59, s: 22 },
];

export function PortadaFrente({ d }: { d: DatosPortada }) {
  return (
    <div className="fe-cub" data-portada={d.portada}>
      <p className="fe-cub-titulo">{d.titulo}</p>
      {d.cajas.slice(0, SITIOS.length).map((c, i) => (
        <Caja
          key={c.etiqueta.join(' ')}
          caja={c}
          tam={`${SITIOS[i].s}cqi`}
          className="fe-cub-caja"
          style={{ left: `${SITIOS[i].x}cqi`, top: `${SITIOS[i].y}cqi`, zIndex: i } as CSSProperties}
        />
      ))}
    </div>
  );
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
