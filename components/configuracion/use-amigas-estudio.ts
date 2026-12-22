'use client';

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';

/** El interruptor «Amigas en la app». Solo cambia con lo que contesta el servidor. */
export function useAmigasDelEstudio() {
  const [amigas, setAmigas] = useState(true);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch('/api/estudio/amigas', { headers: await authHeader() });
        const d = res.ok ? ((await res.json()) as { activas?: boolean }) : null;
        if (vivo && typeof d?.activas === 'boolean') setAmigas(d.activas);
      } catch { /* sin red se queda como está: al pulsar se verá el fallo */ }
    })();
    return () => { vivo = false; };
  }, []);

  const cambiarAmigas = async (activas: boolean): Promise<string | null> => {
    try {
      const res = await fetch('/api/estudio/amigas', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ activas }),
      });
      if (!res.ok) return 'No se ha podido guardar.';
      setAmigas(activas);
      return null;
    } catch {
      return 'Sin conexión. Inténtalo de nuevo.';
    }
  };

  return { amigas, cambiarAmigas };
}
