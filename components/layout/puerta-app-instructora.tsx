'use client';

import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { fetchMisEstudios } from '@/lib/supabase-data';
import { SedeActiva } from '@/components/layout/sede-activa';
import { PanelSkeleton } from '@/components/ui/panel-skeleton';
import {
  destinoInstructoraEnPanel, type DestinoInstructoraEnPanel,
} from '@/lib/avisos/app-instructora';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

// La puerta del panel para quien tiene rol INSTRUCTOR en la sede activa. Sustituye el panel de
// escritorio entero y lo lleva a la parte profesional de su equipo, Tentare Manager: mismo dominio
// y misma sesión que el panel, y acotada a sus clases por el servidor. Desde el 24-dic-2026 ya no
// se le manda a la app del estudio, que es la de las alumnas.
//
// Se va con `location.replace` (sin dejar el panel en el historial: «atrás» no lo devuelve aquí).
// Solo si en otra sede gestiona le deja elegir, porque el selector de sede vive en el panel.

export function PuertaAppInstructora({ studioId, nombre }: { studioId: string; nombre: string }) {
  const { user } = useAuth();
  const [destino, setDestino] = useState<DestinoInstructoraEnPanel | null>(null);

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    // Si falla, `fetchMisEstudios` devuelve [] y queda 'sin-confirmar': nadie
    // sale del panel por un fallo de lectura (ver `destinoInstructoraEnPanel`).
    void fetchMisEstudios().then((sedes) => { if (vivo) setDestino(destinoInstructoraEnPanel(sedes, studioId)); });
    return () => { vivo = false; };
  }, [user, studioId]);

  useEffect(() => {
    if (destino === 'app') window.location.replace(INICIO_MANAGER);
  }, [destino]);

  if (destino === null || destino === 'app') {
    return (
      <main className="min-h-dvh">
        <div className="max-w-[1320px] mx-auto px-4 lg:px-6 py-6 pt-14 lg:pt-6">
          <PanelSkeleton />
        </div>
      </main>
    );
  }

  if (destino === 'sin-confirmar') {
    // El panel la ve como instructora pero la BD no lo confirma: casi siempre un
    // fallo al leer el equipo. No se la saca (podría ser gerencia o recepción).
    return (
      <main className="min-h-dvh flex items-center justify-center px-4" data-testid="puerta-sin-confirmar">
        <div className="w-full max-w-sm space-y-3 text-center">
          <p className="text-[14px] font-medium text-foreground">No hemos podido comprobar tu acceso a {nombre}.</p>
          <p className="text-[13px] text-muted-foreground">Recarga la página. Si das clase aquí, tu trabajo está en Tentare Manager.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-[13px] font-semibold text-brand-foreground"
            >
              Recargar
            </button>
            <a href={INICIO_MANAGER} className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium text-muted-foreground hover:bg-muted">
              Abrir Tentare Manager
            </a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh flex items-center justify-center px-4" data-testid="puerta-app-instructora">
      <div className="w-full max-w-sm space-y-4 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
          <CalendarDays size={20} aria-hidden />
        </span>
        <div className="space-y-1">
          <h1 className="text-[16px] font-semibold text-foreground text-balance">
            En {nombre} tu trabajo está en Tentare Manager
          </h1>
          <p className="text-[13px] text-muted-foreground">
            Tu agenda, pasar lista y escanear las entradas de tus clases.
          </p>
        </div>
        <a
          href={INICIO_MANAGER}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-brand px-5 text-[13px] font-semibold text-brand-foreground"
        >
          Abrir Tentare Manager
        </a>
        {destino === 'elegir' && (
          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-[12px] text-muted-foreground">¿Vienes a llevar otra sede? Cámbiala aquí:</p>
            <div className="flex justify-center">
              <SedeActiva variante="topbar" />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
