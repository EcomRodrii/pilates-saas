'use client';

// ¿Este estudio pide declarar «tengo 18 años o más» al darse de alta? Un sí/no público y mínimo
// (`/api/public/politica-alta`). Mientras no se sabe, o si falla la consulta, NO se muestra nada: el servidor
// sigue siendo quien decide y rechaza el alta sin declaración (422 EDAD_NO_DECLARADA).
import { useEffect, useState } from 'react';

export function useExigeMayorDeEdad(studioId: string | undefined): boolean {
  const [exige, setExige] = useState(false);
  useEffect(() => {
    if (!studioId) return;
    let vivo = true;
    fetch(`/api/public/politica-alta?studioId=${encodeURIComponent(studioId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { exigeMayorDeEdad?: unknown } | null) => { if (vivo) setExige(d?.exigeMayorDeEdad === true); })
      .catch(() => { /* sin dato: no se muestra; el servidor decide */ });
    return () => { vivo = false; };
  }, [studioId]);
  return exige;
}
