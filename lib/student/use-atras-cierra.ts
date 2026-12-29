import { useCallback, useEffect, useRef } from 'react';
import { atarAtras, marcada } from '@/lib/student/atras-cierra';

/**
 * Mientras `abierta`, «atrás» llama a `cerrar` en vez de salir. Devuelve el cierre que usan la X y Escape.
 * `retiene` es de la hoja: devuelve true cuando ese «atrás» no debe cerrarla (`conLaX`: lo ha pedido la X, no el gesto).
 */
export function useAtrasCierra(abierta: boolean, cerrar: () => void, retiene: { readonly current: (conLaX: boolean) => boolean }): () => void {
  const alCerrar = useRef(cerrar);
  useEffect(() => { alCerrar.current = cerrar; });
  // Recargar con la hoja abierta deja su entrada con la hoja ya cerrada: se retrocede sobre ella, que es la misma
  // ficha, para que no haya que pulsar «atrás» dos veces.
  const mirado = useRef(false);
  useEffect(() => {
    if (mirado.current) return;
    mirado.current = true;
    if (!abierta && marcada(window)) window.history.back();
  }, [abierta]);
  const atado = useRef<ReturnType<typeof atarAtras> | null>(null);
  useEffect(() => {
    if (!abierta) return;
    const a = atarAtras(window, { alCerrar: () => alCerrar.current(), retiene: (conLaX) => retiene.current(conLaX) });
    atado.current = a;
    return () => { a.soltar(); atado.current = null; };
  }, [abierta, retiene]);
  return useCallback(() => { if (atado.current) atado.current.cerrar(); else alCerrar.current(); }, []);
}
