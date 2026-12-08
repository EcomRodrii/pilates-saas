'use client';

// «Seguir» un estudio: solo trae sus novedades públicas a Inicio. Cambia cuando contesta el servidor,
// nunca antes; si no se puede saber a quién sigue, no se pinta.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { portalAuthHeader } from '@/lib/student/api-publica';

export function Seguir({ slug }: { slug: string }) {
  const [estado, setEstado] = useState<'sin-sesion' | boolean | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const { data } = await supabasePortal.auth.getSession();
        if (!data.session) { if (vivo) setEstado('sin-sesion'); return; }
        const res = await fetch('/api/app/seguir', { headers: await portalAuthHeader(), cache: 'no-store' });
        const d = res.ok ? (await res.json()) as { slugs?: string[] } : null;
        if (vivo && d?.slugs) setEstado(d.slugs.includes(slug));
      } catch { /* sin botón */ }
    })();
    return () => { vivo = false; };
  }, [slug]);

  if (estado === null) return null;
  if (estado === 'sin-sesion') return <Link href="/app" className="gl-contorno">Seguir</Link>;

  const alternar = async () => {
    setEnviando(true);
    setFallo(false);
    try {
      const res = await fetch('/api/app/seguir', {
        method: estado ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json', ...await portalAuthHeader() },
        body: JSON.stringify({ slug }),
      });
      if (res.ok) setEstado(!estado); else setFallo(true);
    } catch {
      setFallo(true);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <button type="button" className="gl-contorno" aria-pressed={estado} disabled={enviando} onClick={() => void alternar()}>
        {estado ? 'Siguiendo' : 'Seguir'}
      </button>
      {fallo && <small role="alert">No se ha podido. Inténtalo otra vez.</small>}
    </>
  );
}
