'use client';

// En la ficha de una clase cancelada (web y Manager): por qué se canceló y, si fue un festivo ya retirado, reabrirla.
// Nada optimista: lo que se pinta es lo que responde /api/clases/reabrir.

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { AVISO_REAPERTURA, TEXTO_REAPERTURA, type EstadoReapertura } from '@/lib/cierres/reabrir-clase';

const SIN_RED = 'No se ha podido conectar. Inténtalo de nuevo.';

export function ReabrirClase({ sesionId, alReabrir, claseBoton, clasePrincipal }: {
  sesionId: string; alReabrir: () => void; claseBoton: string; clasePrincipal: string;
}) {
  const [estado, setEstado] = useState<EstadoReapertura | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const res = await fetch(`/api/clases/reabrir?sesionId=${encodeURIComponent(sesionId)}`, { headers: await authHeader() }).catch(() => null);
      const d = res?.ok ? await res.json().catch(() => null) as { estado?: EstadoReapertura } | null : null;
      if (vivo && d?.estado && d.estado in TEXTO_REAPERTURA) setEstado(d.estado);
    })();
    return () => { vivo = false; };
  }, [sesionId]);

  async function reabrir() {
    setGuardando(true);
    setError(null);
    const res = await fetch('/api/clases/reabrir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ sesionId }),
    }).catch(() => null);
    const d = await res?.json().catch(() => null) as { ok?: boolean; error?: string } | null | undefined;
    setGuardando(false);
    setConfirmando(false);
    if (res?.ok && d?.ok) { setEstado('abierta'); alReabrir(); return; }
    setError(d?.error ?? SIN_RED);
  }

  // Sin respuesta (o sin permiso) no se enseña nada; ya abierta, tampoco.
  if (!estado || estado === 'abierta') return null;
  return (
    <div data-testid="reabrir-clase" className="space-y-2 text-[13.5px] text-pretty">
      <p>{confirmando ? AVISO_REAPERTURA : TEXTO_REAPERTURA[estado]}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {estado === 'se_puede' && (confirmando ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={clasePrincipal} disabled={guardando} onClick={() => void reabrir()}>
            {guardando ? 'Reabriendo…' : 'Sí, reabrir esta clase'}
          </button>
          <button type="button" className={claseBoton} disabled={guardando} onClick={() => setConfirmando(false)}>No</button>
        </div>
      ) : (
        <button type="button" className={claseBoton} onClick={() => setConfirmando(true)}>Reabrir esta clase</button>
      ))}
    </div>
  );
}
