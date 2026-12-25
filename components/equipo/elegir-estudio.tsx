'use client';

// Acaba de unirse a un equipo. Con un solo estudio entra sin más; con varios se
// le dice que se ha unido y ELIGE dónde entrar: su estudio de siempre no se
// cambia solo (lib/equipo/conservar-estudio-panel.ts).

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { fetchMisEstudios, type SedeSeleccionable } from '@/lib/supabase-data';
import { irASede } from '@/components/layout/sede-activa';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import type { Rol } from '@/lib/types';
import { MarcoAcceso } from '@/components/auth/marco-acceso';

export function ElegirEstudio({ estudioInvitado }: { estudioInvitado: string }) {
  const { user, loading } = useAuth();
  const [estudios, setEstudios] = useState<SedeSeleccionable[] | null>(null);
  const [yendo, setYendo] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [sinLista, setSinLista] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) { window.location.replace('/login'); return; }
    let vivo = true;
    void fetchMisEstudios().then(lista => {
      if (!vivo) return;
      // Acaba de unirse, así que al menos hay uno: vacía es que no se ha podido leer. Se dice, en vez de
      // seguir al panel, que abriría su estudio de siempre como si no se hubiera unido.
      if (lista.length === 0) { setSinLista(true); return; }
      if (lista.length === 1) { window.location.replace('/dashboard'); return; }
      setEstudios([...lista].sort((a, b) => Number(b.id === estudioInvitado) - Number(a.id === estudioInvitado)));
    });
    return () => { vivo = false; };
  }, [user, loading, estudioInvitado]);

  async function entrar(s: SedeSeleccionable) {
    if (!user || yendo) return;
    setYendo(s.id); setError(false);
    if (!await irASede(user.id, s.id, s.nombre)) { setError(true); setYendo(null); }
  }

  const invitado = estudios?.find(s => s.id === estudioInvitado);

  return (
    <MarcoAcceso>
      {sinLista ? (
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card px-6 py-7 text-center flex flex-col gap-3" data-testid="elegir-estudio-sin-lista">
          <h1 className="text-[17px] font-bold text-foreground">No hemos podido cargar tus estudios</h1>
          <p role="alert" className="text-[13.5px] text-muted-foreground">Inténtalo de nuevo en unos segundos.</p>
          <button
            type="button" onClick={() => window.location.reload()}
            className="px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold"
          >
            Reintentar
          </button>
          <a href="/dashboard" className="px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted">
            Ir al panel
          </a>
        </div>
      ) : !estudios ? (
        <p className="text-[13.5px] text-muted-foreground">Activando tu acceso…</p>
      ) : (
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card px-6 py-7 text-center flex flex-col gap-3" data-testid="elegir-estudio">
          <h1 className="text-[19px] font-bold text-foreground leading-tight">
            {invitado ? `Ya formas parte de ${invitado.nombre}` : 'Ya tienes acceso'}
          </h1>
          <p className="text-[13.5px] text-muted-foreground">
            Elige dónde entrar. Puedes cambiar de estudio cuando quieras desde el menú.
          </p>
          {estudios.map(s => (
            <button
              key={s.id} type="button" onClick={() => void entrar(s)} disabled={yendo !== null}
              className={s.id === estudioInvitado
                ? 'px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold disabled:opacity-60'
                : 'px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-60'}
            >
              {s.nombre}
              {s.rol && ETIQUETA_ROL[s.rol as Rol] ? ` · ${ETIQUETA_ROL[s.rol as Rol].label}` : ''}
            </button>
          ))}
          {error && <p role="alert" className="text-[12.5px] text-destructive">No hemos podido cambiar de estudio. Inténtalo de nuevo.</p>}
        </div>
      )}
    </MarcoAcceso>
  );
}
