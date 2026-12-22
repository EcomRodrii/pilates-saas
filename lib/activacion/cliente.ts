import { authHeader } from '../api-client.ts';
import type { TipoEvento } from './eventos.ts';
import type { FilaAprendida } from './ayudas.ts';

// Cliente de la adopción (app/api/activacion/evento). Apuntar nunca espera ni falla: es medir, y lo que ve la
// persona no puede depender de ello. Leer devuelve `null` si no se sabe (sin sesión, sin red): la pantalla espera
// en vez de enseñar lo que quizá ya cerró.

export function apuntarActivacion(tipo: TipoEvento, clave: string, dias?: number): void {
  void (async () => {
    try {
      const cabecera = await authHeader();
      if (!('Authorization' in cabecera)) return;
      await fetch('/api/activacion/evento', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...cabecera },
        body: JSON.stringify({ tipo, clave, ...(dias ? { dias } : {}) }), keepalive: true,
      });
    } catch { /* best-effort */ }
  })();
}

export async function leerAprendido(): Promise<FilaAprendida[] | null> {
  try {
    const cabecera = await authHeader();
    if (!('Authorization' in cabecera)) return null;
    const r = await fetch('/api/activacion/evento', { headers: cabecera });
    if (!r.ok) return null;
    const j = (await r.json()) as { aprendido?: FilaAprendida[] };
    return Array.isArray(j.aprendido) ? j.aprendido : null;
  } catch { return null; }
}
