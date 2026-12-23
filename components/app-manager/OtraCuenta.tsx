'use client';

import { useAuth } from '@/lib/auth-context';

/** Cerrar la sesión de este iPhone y volver a entrar (con la sesión puesta, el panel volvería al mismo sitio). */
export function OtraCuenta() {
  const { signOut } = useAuth();
  return (
    <button type="button" className="py-2 text-[14px] text-muted-foreground underline"
      onClick={async () => {
        await signOut();
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Carga completa: no puede quedar nada de la cuenta anterior en memoria.
        window.location.assign('/login');
      }}>
      Entrar con otra cuenta
    </button>
  );
}
