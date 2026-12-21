// Cliente de /api/suscripciones/baja-preaviso (panel). La cuenta la hace la base; esto solo la pide.
import { authHeader } from '../api-client.ts';
import type { BajaPreaviso } from './baja-preaviso-textos.ts';

export async function consultarBajaPreaviso(
  suscripcionId: string, accion: 'previsualizar' | 'confirmar' | 'revocar',
): Promise<{ ok: true; baja: BajaPreaviso } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/suscripciones/baja-preaviso', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ suscripcionId, accion }),
    });
    const j = await res.json().catch(() => ({})) as BajaPreaviso & { error?: string };
    if (!res.ok) return { ok: false, error: j.error ?? 'No se pudo calcular la baja' };
    return { ok: true, baja: j };
  } catch {
    return { ok: false, error: 'No se pudo calcular la baja' };
  }
}
