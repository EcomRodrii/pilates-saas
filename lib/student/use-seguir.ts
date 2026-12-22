'use client';

// Seguir un estudio. Cambia cuando contesta el servidor, nunca antes, y la cifra es la que él devuelve.
import { useEffect, useState } from 'react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { firmaDeLaCuenta, unirse } from '@/lib/student/unirse';

interface Respuesta { slugs?: string[]; siguiendo?: boolean; seguidores?: number | null }

/** `alta`: seguirlo es además darse de alta (ficha). Solo donde va escrito el aviso, antes del botón. */
export function useSeguir(slug: string, cifraInicial?: number | null, { alta = false }: { alta?: boolean } = {}) {
  /** `null` = aún no se sabe (o no se pudo saber): sin botón. */
  const [estado, setEstado] = useState<'sin-sesion' | boolean | null>(null);
  const [cifra, setCifra] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** `seguir-tras-alta`: la ficha ya está creada y solo falló el segundo paso; hay que decirlo. */
  const [fallo, setFallo] = useState<false | 'si' | 'seguir-tras-alta'>(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const { data } = await supabasePortal.auth.getSession();
        if (!data.session) { if (vivo) setEstado('sin-sesion'); return; }
        const res = await fetch(`/api/app/seguir?slug=${encodeURIComponent(slug)}`, { headers: await portalAuthHeader(), cache: 'no-store' });
        const d = res.ok ? (await res.json()) as Respuesta : null;
        if (!vivo || !d?.slugs) return;
        setEstado(d.slugs.includes(slug));
        if (typeof d.seguidores === 'number') setCifra(d.seguidores);
      } catch { /* sin botón */ }
    })();
    return () => { vivo = false; };
  }, [slug]);

  const alternar = async () => {
    if (typeof estado !== 'boolean') return;
    setEnviando(true);
    setFallo(false);
    let dadaDeAlta = false;
    const fallar = () => setFallo(dadaDeAlta ? 'seguir-tras-alta' : 'si');
    try {
      // Primero la ficha y después el seguir: si el alta falla, el botón sigue en «Seguir» y se puede reintentar.
      if (alta && !estado) {
        const firma = await firmaDeLaCuenta();
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Sale de la ficha: se quiere la carga completa.
        if (!firma) { window.location.assign('/app/datos'); return; }
        if (!(await unirse({ slug }, firma))) { fallar(); return; }
        dadaDeAlta = true;
      }
      const res = await fetch('/api/app/seguir', {
        method: estado ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json', ...await portalAuthHeader() },
        body: JSON.stringify({ slug }),
      });
      if (!res.ok) { fallar(); return; }
      const d = (await res.json().catch(() => null)) as Respuesta | null;
      setEstado(!estado);
      if (typeof d?.seguidores === 'number') setCifra(d.seguidores);
    } catch {
      fallar();
    } finally {
      setEnviando(false);
    }
  };

  return { estado, seguidores: cifra ?? cifraInicial ?? null, enviando, fallo, alternar, alta };
}
