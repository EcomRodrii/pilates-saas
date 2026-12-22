// Tras cerrar las demás sesiones: que sus dispositivos dejen de recibir avisos.

/** `false` si no se ha podido; quien llama lo dice, no lo da por hecho. */
export async function cortarAvisosDeOtros(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    // El dispositivo propio se conserva: el navegador dice cuál es.
    let conservar: string | undefined;
    try {
      for (const reg of await navigator.serviceWorker.getRegistrations()) {
        conservar = (await reg.pushManager.getSubscription())?.endpoint ?? conservar;
      }
    } catch { /* sin avisos en este navegador */ }
    const res = await fetch('/api/auth/cuenta-seguridad?avisos=otros', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ conservar }),
    });
    return res.ok;
  } catch { return false; }
}
