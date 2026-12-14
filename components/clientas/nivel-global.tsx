'use client';

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';

type Nivel = { visible: true; nivel: number; color: string | null; marco: string | null };

/** El nivel global de la clienta en su ficha. Sin permiso suyo (o sin cuenta) no pinta nada. */
export function NivelGlobal({ socioId }: { socioId: string }) {
  const [dato, setDato] = useState<{ id: string; n: Nivel } | null>(null);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/perfil-global`, { headers: await authHeader() }).catch(() => null);
      const n = res?.ok ? ((await res.json()) as Nivel | { visible: false }) : null;
      if (vivo && n?.visible) setDato({ id: socioId, n });
    })();
    return () => { vivo = false; };
  }, [socioId]);
  if (!dato || dato.id !== socioId) return null;
  const { nivel, color, marco } = dato.n;
  return (
    <span data-testid="nivel-global" className="inline-flex items-center gap-1 rounded-full border-2 px-2 py-0.5 text-xs font-semibold"
      style={{ borderColor: marco ?? 'var(--border)', color: color ?? undefined }}>
      Nivel {nivel}
    </span>
  );
}
