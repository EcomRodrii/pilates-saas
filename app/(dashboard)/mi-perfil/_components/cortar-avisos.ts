import { supabase } from '@/lib/db/supabase';

/** Tras cerrar las demás sesiones: que sus dispositivos dejen de recibir avisos. */
export async function cortarAvisosDeOtros(): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return false;
    let conservar: string | undefined;
    try { conservar = (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.endpoint; } catch { /* sin avisos en este navegador */ }
    const res = await fetch('/api/auth/cuenta-seguridad?avisos=otros', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ conservar }),
    });
    return res.ok;
  } catch { return false; }
}
