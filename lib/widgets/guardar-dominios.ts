import { authHeader } from '@/lib/api-client';

/** Las webs donde se pueden incrustar los widgets (el servidor valida cada una). */
export async function guardarDominiosWidget(dominios: string[]): Promise<{ ok: true; dominios: string[] } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/estudio/widget-dominios', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ dominios }),
    });
    const data = await res.json().catch(() => null) as { dominios?: unknown; error?: string } | null;
    if (!res.ok || !Array.isArray(data?.dominios)) return { ok: false, error: data?.error ?? 'No se han podido guardar los dominios' };
    return { ok: true, dominios: data.dominios as string[] };
  } catch {
    return { ok: false, error: 'No se han podido guardar los dominios. Revisa tu conexión.' };
  }
}
