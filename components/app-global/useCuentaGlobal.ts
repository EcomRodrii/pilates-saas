'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { CLAVE_ULTIMO_ESTUDIO, conElUltimoPrimero, type EstudioDeLaCuenta } from '@/lib/app-nativa/mis-estudios';
import { capaGlobalActiva } from '@/lib/app-nativa/capa-global';
import type { Novedad } from '@/lib/descubrir/modelo';
import type { MensajeDeEstudio } from '@/lib/mensajeria/bandeja-global';

export type MiEstudio = EstudioDeLaCuenta & { icono: string; color?: string | null; foto?: string | null };
export type EstudioPropio = { slug: string; nombre: string; ciudad: string | null; icono: string; color?: string | null };
export type Proxima = { slug: string; inicio: string; clase: string; instructora: string | null };
export type CuentaGlobal = { nombre: string | null; email: string; estudios: MiEstudio[]; propias: EstudioPropio[]; proximas: Proxima[]; novedades: Novedad[]; completadas: number; mensajes: MensajeDeEstudio[] };

// Lo último que se pintó, para que cambiar de pestaña no vuelva al esqueleto: se enseña al momento y se
// refresca por detrás. Solo en memoria (salir recarga la página) y atado al id de la cuenta.
let ultima: { userId: string; conMensajes: boolean; cuenta: CuentaGlobal } | null = null;

/** `null` = cargando. Sin sesión, sin segundo paso o sin la capa global, decide la entrada (`/app`). */
export function useCuentaGlobal(conMensajes = false): { cuenta: CuentaGlobal | 'error' | null; reintentar: () => void; refrescar: () => Promise<void> } {
  const r = useRouter();
  const [cuenta, setCuenta] = useState<CuentaGlobal | 'error' | null>(() => (ultima && (!conMensajes || ultima.conMensajes) ? ultima.cuenta : null));
  const [intento, setIntento] = useState(0);

  const alTerminar = useRef<(() => void) | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        if (!capaGlobalActiva()) { r.replace('/app?elegir=1'); return; }
        const { data } = await supabasePortal.auth.getSession();
        if (!data.session) { ultima = null; if (vivo) r.replace('/app'); return; }
        if (ultima && ultima.userId !== data.session.user.id) { ultima = null; if (vivo) setCuenta(null); }
        const res = await fetch(`/api/app/mis-estudios?capa=1${conMensajes ? '&mensajes=1' : ''}`, { headers: await portalAuthHeader(), cache: 'no-store' });
        const d = (await res.json().catch(() => null)) as Partial<CuentaGlobal> | null;
        if (!vivo) return;
        if (res.status === 401 || res.status === 403) { ultima = null; r.replace('/app'); return; }
        // Con algo ya pintado, un refresco que falla no lo cambia por una pantalla de error.
        if (!res.ok || !Array.isArray(d?.estudios)) { if (!ultima) setCuenta('error'); return; }
        let ultimo: string | null = null;
        try { ultimo = localStorage.getItem(CLAVE_ULTIMO_ESTUDIO); } catch { /* modo privado */ }
        const meta = data.session.user.user_metadata as { full_name?: string; name?: string } | undefined;
        const nueva: CuentaGlobal = {
          nombre: d.nombre ?? (meta?.full_name ?? meta?.name)?.trim().split(/\s+/)[0] ?? null,
          email: data.session.user.email ?? '',
          estudios: conElUltimoPrimero(d.estudios, ultimo),
          propias: d.propias ?? [],
          proximas: d.proximas ?? [],
          novedades: d.novedades ?? [],
          completadas: d.completadas ?? 0,
          mensajes: d.mensajes ?? [],
        };
        ultima = { userId: data.session.user.id, conMensajes, cuenta: nueva };
        setCuenta(nueva);
      } catch { if (vivo && !ultima) setCuenta('error'); }
      finally { if (vivo) { alTerminar.current?.(); alTerminar.current = null; } }
    })();
    return () => { vivo = false; };
  }, [intento, r, conMensajes]);

  const reintentar = useCallback(() => { setCuenta(null); setIntento((n) => n + 1); }, []);
  // Tirar para actualizar: vuelve a pedir SIN borrar lo pintado y avisa al acabar.
  const refrescar = useCallback(() => new Promise<void>((hecho) => { alTerminar.current = hecho; setIntento((n) => n + 1); }), []);
  return { cuenta, reintentar, refrescar };
}
