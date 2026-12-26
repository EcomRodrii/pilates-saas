// Cliente de /api/suscripciones/baja-preaviso (panel). La cuenta la hace la base; esto solo la pide.
import { authHeader } from '../api-client.ts';
import type { BajaPreaviso } from './baja-preaviso-textos.ts';

export async function consultarBajaPreaviso(
  suscripcionId: string, accion: 'previsualizar' | 'confirmar' | 'revocar',
  /** Al confirmar: la fecha efectiva que se enseñó. Si la cuenta de hoy da otra, el servidor no fija nada (409). */
  fechaEfectivaEsperada?: string | null,
): Promise<{ ok: true; baja: BajaPreaviso } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/suscripciones/baja-preaviso', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ suscripcionId, accion, ...(fechaEfectivaEsperada ? { fechaEfectivaEsperada } : {}) }),
    });
    const j = await res.json().catch(() => ({})) as BajaPreaviso & { error?: string };
    if (!res.ok) return { ok: false, error: j.error ?? 'No se pudo calcular la baja' };
    return { ok: true, baja: j };
  } catch {
    return { ok: false, error: 'No se pudo calcular la baja' };
  }
}

export interface ReservaPosterior { inicio: string; claseFija: boolean }

/** Lo que tiene reservado después del último día de la cuota. `null` = no se ha podido leer. */
export async function consultarReservasTrasBaja(suscripcionId: string, hasta: string): Promise<ReservaPosterior[] | null> {
  try {
    const res = await fetch('/api/suscripciones/baja-reservas', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ suscripcionId, hasta }),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { reservas?: ReservaPosterior[] }).reservas ?? null;
  } catch {
    return null;
  }
}
