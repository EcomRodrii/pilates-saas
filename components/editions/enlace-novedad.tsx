'use client';

import { useState } from 'react';

/** Copia el enlace directo a una novedad (…/editions/2027#id). Si el portapapeles no está, el enlace navega al ancla. */
export function EnlaceNovedad({ id, titulo }: { id: string; titulo: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <a
      href={`#${id}`}
      className="fe-ancla"
      aria-label={`Copiar el enlace a «${titulo}»`}
      onClick={async (e) => {
        if (!navigator.clipboard) return;
        e.preventDefault();
        const url = `${location.origin}${location.pathname}#${id}`;
        try {
          await navigator.clipboard.writeText(url);
          history.replaceState(null, '', `#${id}`);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 1800);
        } catch { location.hash = id; }
      }}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.6 2.6 0 013.7 3.7L10.7 8.2M9 11.5l-1.2 1.2a2.6 2.6 0 01-3.7-3.7L5.3 7.8" />
      </svg>
      <span aria-live="polite">{copiado ? 'Copiado' : 'Enlace'}</span>
    </a>
  );
}
