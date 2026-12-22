'use client';

import type { ReactNode } from 'react';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';
import { MarcoAvatar } from '@/components/student/domain/MarcoAvatar';

/** Una persona en una lista: avatar con sus iniciales, nombre, una línea y lo que se puede hacer. */
export function FilaPersona({ nombre, sub, enLinea, derecha, children, adorno }: {
  adorno?: { color: string | null; marco: string | null; titulo: string | null } | null;
  nombre: string; sub?: string | null; enLinea?: boolean; derecha?: ReactNode; children?: ReactNode;
}) {
  const [primero, ...resto] = nombre.split(' ');
  return (
    <div className="fila-persona">
      <div className="fila-persona__linea">
        <span className="fila-persona__avatar">
          <MarcoAvatar marco={adorno?.marco} lado={44} reservaHueco>
            <AvatarSocia nombre={primero} apellidos={resto.join(' ')} fotoUrl={null} size={44} />
          </MarcoAvatar>
          {enLinea && <span className="fila-persona__punto" aria-hidden />}
        </span>
        <span className="fila-persona__texto">
          <span className="fila-persona__nombre" style={adorno?.color ? { color: adorno.color } : undefined}>{nombre}</span>
          {(adorno?.titulo || sub) && (
            <span className="t-meta" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {[adorno?.titulo, sub].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
        {derecha}
      </div>
      {children}
    </div>
  );
}
