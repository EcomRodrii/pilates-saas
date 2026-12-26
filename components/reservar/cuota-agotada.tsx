'use client';

// Una cuota sin plaza (I-048): se dice y no hay botón de pago. Con los avisos encendidos y sesión, puede apuntarse.
import { useState } from 'react';
import type { ResultadoEspera } from '@/lib/student/comprar';

export function CuotaAgotada({ conEspera, onAvisar }: { conEspera?: boolean; onAvisar?: () => Promise<ResultadoEspera> }) {
  const [apuntando, setApuntando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoEspera | null>(null);

  async function avisar() {
    if (!onAvisar || apuntando) return;
    setApuntando(true);
    setResultado(await onAvisar());
    setApuntando(false);
  }

  return (
    <div data-testid="cuota-agotada" style={{ fontSize: 12.5, lineHeight: 1.4, color: 'var(--portal-muted)', marginTop: 8 }}>
      <strong style={{ display: 'block', color: 'var(--portal-ink)' }}>Completa</strong>
      {resultado?.ok ? (
        <span role="status">Eres la número {resultado.posicion} de la lista de espera. No se ha reservado plaza ni cobrado nada.</span>
      ) : (
        <>
          <span role={resultado ? 'alert' : undefined}>
            {resultado ? resultado.error : conEspera && !onAvisar ? 'Entra en tu cuenta para que te avisemos.' : 'Ahora no quedan plazas.'}
          </span>
          {conEspera && onAvisar && (
            <button type="button" onClick={() => void avisar()} disabled={apuntando}
              style={{ display: 'block', marginTop: 6, padding: 0, border: 0, background: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: 'var(--portal-brand)', textDecoration: 'underline' }}>
              {apuntando ? 'Apuntándote…' : 'Avisarme cuando haya plaza'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
