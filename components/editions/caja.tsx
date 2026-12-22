import type { CSSProperties } from 'react';
import type { Caja as DatosCaja } from '@/lib/editions/2027/cajas';
import { Icono } from './iconos';

// La caja de una novedad: un objeto 3D hecho solo con CSS (frente, canto y tapa), con su nombre en versal en el frente y
// un icono de línea. Es el «producto» de cada novedad, el mismo en su bloque, en las tarjetas y en la portada del disco.
// Decorativa: el nombre de verdad va en el texto de al lado. El tamaño lo da --s (ancho del frente).
export function Caja({ caja, tam, className, style }: { caja: DatosCaja; tam?: string; className?: string; style?: CSSProperties }) {
  const larga = Math.max(...caja.etiqueta.map((l) => l.length));
  return (
    <span
      className={`fe-caja ${className ?? ''}`}
      data-tono={caja.tono}
      style={{ ...(tam ? { '--s': tam } : null), '--letras': Math.max(larga, 5), ...style } as CSSProperties}
      aria-hidden="true"
    >
      <span className="fe-caja-cuerpo">
        <span className="fe-caja-cara fe-caja-tapa" />
        <span className="fe-caja-cara fe-caja-canto" />
        <span className="fe-caja-cara fe-caja-frente">
          <small>Tentare</small>
          <b>{caja.etiqueta.map((l) => <span key={l}>{l}</span>)}</b>
          <Icono nombre={caja.icono} className="fe-caja-icono" />
        </span>
      </span>
    </span>
  );
}
