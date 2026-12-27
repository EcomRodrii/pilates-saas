'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Smartphone, X } from 'lucide-react';
import { APP_STORE_URL } from '@/lib/landing/app-store';
import { CLAVE_AVISO_APP_STORE, debeVerAvisoAppStore } from '@/lib/aviso-app-store';

// «Descarga Tentare en la App Store para tus clientes»: una notificación flotante que se cierra con la X y no
// vuelve. Se lee localStorage en un efecto porque no existe en el render del servidor.
export function AvisoAppStore({ rol }: { rol: string | null | undefined }) {
  const enInicio = usePathname() === '/dashboard'; // solo en Inicio: en el resto del panel flotaría sobre lo que se está haciendo
  const [descartado, setDescartado] = useState(true); // cerrado hasta saber que no lo estaba: sin parpadeo

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage solo se puede leer fuera del render.
      setDescartado(localStorage.getItem(CLAVE_AVISO_APP_STORE) === '1');
    } catch { setDescartado(false); /* modo privado: se enseña, y se cierra por esta sesión */ }
  }, []);

  if (!enInicio || !debeVerAvisoAppStore(rol, descartado)) return null;

  function cerrar() {
    setDescartado(true);
    try { localStorage.setItem(CLAVE_AVISO_APP_STORE, '1'); } catch { /* sin almacenamiento: vuelve en la próxima visita */ }
  }

  return (
    <aside
      role="status"
      aria-label="Aviso: la app de Tentare"
      data-testid="aviso-app-store"
      // Mientras sale el recorrido rápido espera: en el móvil tapa la barra que el recorrido señala. Y mientras el estudio se
      // prepara (`data-momento`, inicio-adaptativo.tsx): sus clientes aún no pueden reservar, y tapa la primera tarjeta.
      className="[body:has([data-testid=recorrido-rapido])_&]:hidden [body:has([data-momento=cargando],[data-momento=configurando],[data-momento=lista])_&]:hidden fixed bottom-4 left-4 right-4 z-40 flex items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-xl sm:right-auto sm:max-w-sm lg:left-[236px]"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
        <Smartphone size={18} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-foreground">Descarga Tentare en la App Store para tus clientes</p>
        <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
          Ya está disponible. Tus clientes la descargan, entran con su correo y ven tu estudio.
        </p>
        <a
          href={APP_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background"
        >
          Ver en la App Store
        </a>
      </div>
      <button type="button" aria-label="Cerrar aviso" onClick={cerrar} className="-m-1 rounded-md p-1 text-muted-foreground hover:text-foreground">
        <X size={16} aria-hidden />
      </button>
    </aside>
  );
}
