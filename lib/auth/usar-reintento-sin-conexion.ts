import { useEffect } from 'react';

/** Mientras haya una sesión que no se puede renovar por la red: otro intento al volver la red, al volver a la app y cada 10 s. */
export function useReintentarSinConexion(activo: boolean, intentar: () => unknown) {
  useEffect(() => {
    if (!activo) return;
    const otra = () => { if (document.visibilityState === 'visible') void intentar(); };
    const t = setInterval(otra, 10_000);
    window.addEventListener('online', otra);
    document.addEventListener('visibilitychange', otra);
    return () => { clearInterval(t); window.removeEventListener('online', otra); document.removeEventListener('visibilitychange', otra); };
  }, [activo, intentar]);
}
