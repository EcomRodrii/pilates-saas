import { useCallback, useEffect, useRef } from 'react';
import { atarAtras } from '@/lib/student/atras-cierra';

/** Mientras `abierta`, «atrás» llama a `cerrar` en vez de salir. Devuelve el cierre que usan la X y Escape. */
export function useAtrasCierra(abierta: boolean, cerrar: () => void, bloqueada: { readonly current: boolean }): () => void {
  const alCerrar = useRef(cerrar);
  useEffect(() => { alCerrar.current = cerrar; });
  const atado = useRef<ReturnType<typeof atarAtras> | null>(null);
  useEffect(() => {
    if (!abierta) return;
    const a = atarAtras(window, { alCerrar: () => alCerrar.current(), bloqueada: () => bloqueada.current });
    atado.current = a;
    return () => { a.soltar(); atado.current = null; };
  }, [abierta, bloqueada]);
  return useCallback(() => { if (atado.current) atado.current.cerrar(); else alCerrar.current(); }, []);
}
