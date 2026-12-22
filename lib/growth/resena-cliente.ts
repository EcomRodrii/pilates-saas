// Lado del navegador de la invitación a reseñar Tentare. Lo que se pinta lo decide el servidor (/api/growth/resena).
import { authHeader } from '../api-client.ts';
import type { AccionInvitacion, FaseInvitacion, OrigenClic } from './invitacion-resena.ts';
import type { DestinoResena } from './resenas-plataformas.ts';

export interface InvitacionResenaDatos { fase: FaseInvitacion; destinos: DestinoResena[] }

let pedida: { usuario: string; p: Promise<InvitacionResenaDatos | null> } | null = null;

/** Una sola lectura por carga del panel y persona: la tarjeta vive en varias pantallas. */
export function cargarInvitacion(usuario: string): Promise<InvitacionResenaDatos | null> {
  if (pedida?.usuario !== usuario) {
    pedida = {
      usuario,
      p: (async () => {
        try {
          const res = await fetch('/api/growth/resena', { headers: await authHeader() });
          if (!res.ok) return null;
          const inv = (await res.json() as { invitacion?: InvitacionResenaDatos | null }).invitacion;
          return inv && Array.isArray(inv.destinos) && inv.destinos.length ? inv : null;
        } catch { return null; } // sin red no se enseña nada: no es un aviso que haya que reclamar
      })(),
    };
  }
  return pedida.p;
}

/** Ya respondió: en lo que queda de esta carga no vuelve a salir en otra pantalla. */
export function olvidarInvitacion(): void {
  if (pedida) pedida = { usuario: pedida.usuario, p: Promise.resolve(null) };
}

let vista: string | null = null;

/** La tarjeta ha entrado en pantalla. `true` solo la primera vez de esta carga (otra pantalla no la repite). */
export function apuntarVista(usuario: string): boolean {
  if (vista === usuario) return false;
  vista = usuario;
  void enviarAccion('mostrada').then(ok => { if (!ok && vista === usuario) vista = null; }); // se reintenta en la próxima
  return true;
}

/** `keepalive`: el toque abre otra web y la petición tiene que salir igual. */
export async function enviarAccion(
  accion: AccionInvitacion, clic?: { plataforma: string; origen: OrigenClic },
): Promise<boolean> {
  try {
    const res = await fetch('/api/growth/resena', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ accion, ...clic }),
    });
    return res.ok;
  } catch { return false; }
}
