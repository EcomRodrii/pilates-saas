'use client';

import { useCallback, useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import type { DatosUsuarios } from '@/lib/usuarios/tipos';
import { ERROR_RED } from '@/lib/errores';

/** Llamada a `/api/usuarios*`: o los datos, o el mensaje para enseñar. Nunca lanza. */
export async function pedirUsuarios<T>(ruta: string, init?: { method?: string; body?: unknown }): Promise<{ ok: true; datos: T } | { ok: false; error: string; code?: string }> {
  try {
    const res = await fetch(ruta, {
      method: init?.method ?? 'GET',
      headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(await authHeader()) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
    if (!res.ok || !data) return { ok: false, error: data?.error ?? 'No se ha podido completar. Inténtalo de nuevo.', code: data?.code };
    return { ok: true, datos: data };
  } catch {
    return { ok: false, error: ERROR_RED };
  }
}

export function useUsuarios() {
  const [datos, setDatos] = useState<DatosUsuarios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const recargar = useCallback(() => setVuelta(v => v + 1), []);
  useEffect(() => {
    let vivo = true;
    void pedirUsuarios<DatosUsuarios>('/api/usuarios').then(r => {
      if (!vivo) return;
      if (r.ok && Array.isArray(r.datos.usuarios)) { setDatos(r.datos); setError(null); }
      // Un fallo de carga no es una lista vacía.
      else setError(r.ok ? 'No se han podido cargar los usuarios.' : r.error);
    });
    return () => { vivo = false; };
  }, [vuelta]);
  return { datos, error, recargar };
}
