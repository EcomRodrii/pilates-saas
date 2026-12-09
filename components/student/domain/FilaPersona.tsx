'use client';

import type { ReactNode } from 'react';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';

/** Una persona en una lista: avatar con sus iniciales, nombre, una línea y lo que se puede hacer. */
export function FilaPersona({ nombre, sub, enLinea, derecha, children }: {
  nombre: string; sub?: string | null; enLinea?: boolean; derecha?: ReactNode; children?: ReactNode;
}) {
  const [primero, ...resto] = nombre.split(' ');
  return (
    <div className="fila-persona">
      <div className="fila-persona__linea">
        <span className="fila-persona__avatar">
          <AvatarSocia nombre={primero} apellidos={resto.join(' ')} fotoUrl={null} size={44} />
          {enLinea && <span className="fila-persona__punto" aria-hidden />}
        </span>
        <span className="fila-persona__texto">
          <span className="fila-persona__nombre">{nombre}</span>
          {sub && <span className="t-meta">{sub}</span>}
        </span>
        {derecha}
      </div>
      {children}
    </div>
  );
}
