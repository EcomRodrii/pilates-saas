'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CLAVE_FRANJA } from './franja-oferta-reglas';

const ocultar = () => document.documentElement.setAttribute('data-sin-franja', '');

export function CerrarFranja({ finMs }: { finMs: number }) {
  // Una pestaña que sigue abierta al acabar el plazo: desaparece en ese momento, sin recargar.
  useEffect(() => {
    const falta = finMs - Date.now();
    // Más de 24,8 días no caben en un `setTimeout` (saltaría en el acto): esa pestaña lo verá al recargar.
    if (falta > 2_147_483_647) return;
    const t = setTimeout(ocultar, Math.max(falta, 0));
    return () => clearTimeout(t);
  }, [finMs]);

  return (
    <button
      type="button"
      className="fo-cerrar"
      aria-label="Cerrar el anuncio"
      onClick={() => {
        ocultar();
        try { localStorage.setItem(CLAVE_FRANJA, '1'); } catch { /* sin almacenamiento: vuelve a salir al recargar */ }
      }}
    >
      <X size={18} aria-hidden="true" />
    </button>
  );
}
