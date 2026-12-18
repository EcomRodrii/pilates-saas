'use client';

// Política mínima de alta de un estudio, pública (`/api/public/politica-alta`): dos sí/no.
//  · exigeMayorDeEdad: pedir declarar «tengo 18 años o más».
//  · altaMinima: el estudio pide solo nombre y correo (sin apellidos en el panel ni teléfono en el checkout invitada).
// Mientras no se sabe, o si falla la consulta, se usa el comportamiento de siempre (todo `false`): el servidor
// sigue siendo quien decide y rechaza el alta sin declaración (422 EDAD_NO_DECLARADA).
import { useEffect, useState } from 'react';

export interface PoliticaAltaPublica { exigeMayorDeEdad: boolean; altaMinima: boolean }
const SIN_DATO: PoliticaAltaPublica = { exigeMayorDeEdad: false, altaMinima: false };

export function usePoliticaAlta(studioId: string | undefined): PoliticaAltaPublica {
  const [pol, setPol] = useState<PoliticaAltaPublica>(SIN_DATO);
  useEffect(() => {
    if (!studioId) return;
    let vivo = true;
    fetch(`/api/public/politica-alta?studioId=${encodeURIComponent(studioId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { exigeMayorDeEdad?: unknown; altaMinima?: unknown } | null) => {
        if (vivo) setPol({ exigeMayorDeEdad: d?.exigeMayorDeEdad === true, altaMinima: d?.altaMinima === true });
      })
      .catch(() => { /* sin dato: comportamiento de siempre; el servidor decide */ });
    return () => { vivo = false; };
  }, [studioId]);
  return pol;
}

export function useExigeMayorDeEdad(studioId: string | undefined): boolean {
  return usePoliticaAlta(studioId).exigeMayorDeEdad;
}
