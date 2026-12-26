'use client';

import { useEffect, useState } from 'react';
import { Check, Link2 } from 'lucide-react';

// Copiar el enlace directo a una novedad. Es un enlace de verdad: sin JavaScript, o si el navegador no deja copiar, lleva
// a su ancla y la dirección se copia de la barra.
export function CopiarEnlace({ id, titulo, conTexto = false }: { id: string; titulo: string; conTexto?: boolean }) {
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!copiado) return;
    const t = setTimeout(() => setCopiado(false), 2200);
    return () => clearTimeout(t);
  }, [copiado]);

  return (
    <a
      href={`#${id}`}
      className="fe27-copiar"
      data-copiado={copiado || undefined}
      aria-label={conTexto ? undefined : `Copiar el enlace a ${titulo}`}
      onClick={(ev) => {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || !navigator.clipboard) return;
        ev.preventDefault();
        const url = `${window.location.origin}${window.location.pathname}#${id}`;
        navigator.clipboard.writeText(url).then(() => setCopiado(true), () => { window.location.hash = id; });
      }}
    >
      {copiado ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
      {conTexto && <span>{copiado ? 'Enlace copiado' : 'Copiar enlace'}</span>}
      <span className="fe-oculto" role="status">{copiado ? 'Enlace copiado' : ''}</span>
    </a>
  );
}
