'use client';

// Con el modo kiosco de Manager encendido, este dispositivo está en la puerta del estudio, con la sesión de alguien del
// equipo y sin nadie delante. Sin esto, «atrás» o escribir una dirección abrirían el panel sin poner el PIN.
// Va en la raíz, por encima de todo lo que tiene sesión: una pantalla nueva queda cubierta sin acordarse.

import { useEffect, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { usuarioDeLaSesion } from '@/lib/gestion/cache-lectura';
import { RUTA_KIOSCO, seVeConElKiosco } from '@/lib/gestion/rutas';
import { useKiosco } from '@/components/manager/use-kiosco';

function guardada(): string | null {
  try { return usuarioDeLaSesion(window.localStorage); } catch { return null; }
}

export function PuertaKiosco({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const ruta = usePathname();
  const quien = user?.id ?? null;
  // Con el token caducado y sin red, auth no dice quién es, pero la sesión sigue en el dispositivo.
  const fuera = useKiosco(quien ?? guardada()) !== null && !seVeConElKiosco(ruta);
  useEffect(() => { if (fuera) window.location.replace(RUTA_KIOSCO); }, [fuera]);

  // «No sé el PIN» cierra la sesión y apaga el kiosco. Si «atrás» devuelve una página del panel tal como se dejó, sus
  // datos seguirían pintados sin sesión: se esconde y se vuelve a cargar, que ya lleva a la entrada.
  useEffect(() => {
    const alRestaurar = (e: PageTransitionEvent) => {
      if (!e.persisted || !quien || guardada() === quien) return;
      document.documentElement.style.visibility = 'hidden';
      window.location.reload();
    };
    window.addEventListener('pageshow', alRestaurar);
    return () => window.removeEventListener('pageshow', alRestaurar);
  }, [quien]);
  return fuera ? null : children;
}
