'use client';

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import type { RepartoDeSuscripcion, FilaSaldoReparto } from '@/lib/student/mis-bonos-servidor';

/**
 * Lo que le queda de cada actividad en su cuota repartida: la misma cuenta que ve en su cuenta y que decide si puede
 * reservar. Se pide al abrir la ficha; mientras carga o si falla no se enseña ninguna cifra.
 */
export function SaldoPorActividad({ socioId, suscripcionId }: { socioId: string; suscripcionId: string }) {
  const [filas, setFilas] = useState<FilaSaldoReparto[] | 'cargando' | 'error'>('cargando');
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/saldo-reparto`, { headers: await authHeader() });
        if (!res.ok) throw new Error(String(res.status));
        const { cuotas } = (await res.json()) as { cuotas: RepartoDeSuscripcion[] };
        if (vivo) setFilas(cuotas.find((c) => c.suscripcionId === suscripcionId)?.filas ?? []);
      } catch {
        if (vivo) setFilas('error');
      }
    })();
    return () => { vivo = false; };
  }, [socioId, suscripcionId, intento]);

  if (filas === 'cargando') return <p role="status" className="mt-3 text-[12.5px] text-muted-foreground">Contando sus sesiones…</p>;
  if (filas === 'error') {
    return (
      <p role="alert" className="mt-3 text-[12.5px] text-muted-foreground">
        No hemos podido contar sus sesiones.{' '}
        <button type="button" className="zona-tactil font-semibold text-foreground underline underline-offset-2"
          onClick={() => { setFilas('cargando'); setIntento((n) => n + 1); }}>
          Reintentar
        </button>
      </p>
    );
  }
  return <FilasSaldo filas={filas} titulo="Sesiones de este periodo de cobro" />;
}

/** Una fila por actividad, con lo que queda. También la usa un bono combinado, que ya trae su saldo y no pide nada. */
export function FilasSaldo({ filas, titulo }: { filas: Pick<FilaSaldoReparto, 'actividades' | 'sesiones' | 'usadas'>[]; titulo: string }) {
  if (filas.length === 0) return null;
  return (
    <div data-testid="saldo-por-actividad" className="mt-3">
      <p className="mb-1.5 text-[12px] text-muted-foreground">{titulo}</p>
      <ul className="space-y-2">
        {filas.map((f) => {
          const quedan = Math.max(0, f.sesiones - f.usadas);
          return (
            <li key={f.actividades}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12.5px]">
                <span className="min-w-0 text-foreground">{f.actividades}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">Quedan {quedan} de {f.sesiones}</span>
              </div>
              <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-foreground/60" style={{ width: `${(quedan / Math.max(1, f.sesiones)) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
