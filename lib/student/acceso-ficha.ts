// «¿Ya eres cliente?» en la app del estudio y en su web: lo que hace el navegador. La decisión es del servidor
// (`/api/public/acceso-ficha`); aquí solo se guarda lo que la persona ha contestado y el enlace con el que ha llegado.
import { supabasePortal } from '@/lib/db/supabase-portal';

export interface EstadoAccesoCliente {
  activo: boolean;
  conFicha: boolean;
  solicitud: 'pendiente' | 'rechazada' | null;
  preguntar: boolean;
}

const almacen = () => (typeof window === 'undefined' ? null : window.sessionStorage);
const leer = (k: string) => { try { return almacen()?.getItem(k) ?? null; } catch { return null; } };
const guardar = (k: string, v: string | null) => {
  try { if (v === null) almacen()?.removeItem(k); else almacen()?.setItem(k, v); } catch { /* modo privado */ }
};

// Por estudio Y por cuenta: otra persona en la misma pestaña no hereda la respuesta.
async function clavePrimeraVez(studioId: string): Promise<string> {
  const { data } = await supabasePortal.auth.getSession();
  return `st_primera_vez_${studioId}_${data.session?.user.id ?? ''}`;
}
export const primeraVezMarcada = async (studioId: string) => leer(await clavePrimeraVez(studioId)) === '1';
export const marcarPrimeraVez = async (studioId: string) => guardar(await clavePrimeraVez(studioId), '1');

const claveInvitacion = (slug: string) => `st_invita_${slug}`;
/** El enlace personal llega en el fragmento (`#invita=…`), que no viaja al servidor. Se guarda y se quita de la barra. */
export function recogerInvitacion(slug: string): void {
  if (typeof window === 'undefined') return;
  const m = /[#&]invita=([A-Za-z0-9_-]{43})(?:&|$)/.exec(window.location.hash);
  if (!m) return;
  guardar(claveInvitacion(slug), m[1]);
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}
export const invitacionGuardada = (slug: string) => leer(claveInvitacion(slug));
export const olvidarInvitacion = (slug: string) => guardar(claveInvitacion(slug), null);

async function cabeceras(): Promise<Record<string, string> | null> {
  const { data } = await supabasePortal.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : null;
}

export async function leerEstadoAcceso(studioId: string): Promise<EstadoAccesoCliente | null> {
  try {
    const auth = await cabeceras();
    if (!auth) return null;
    const res = await fetch(`/api/public/acceso-ficha?studioId=${encodeURIComponent(studioId)}`, { headers: auth, cache: 'no-store' });
    return res.ok ? (await res.json()) as EstadoAccesoCliente : null;
  } catch {
    return null;
  }
}

/** Sin ficha: ¿hay algo que resolver antes de darla de alta? (invitación, solicitud o «¿ya eres cliente?»). */
export async function debePasarPorAccesoCliente(studioId: string, slug: string): Promise<boolean> {
  const e = await leerEstadoAcceso(studioId);
  if (!e?.activo || e.conFicha) return false;
  if (e.solicitud === 'pendiente' || invitacionGuardada(slug)) return true;
  return e.preguntar && !(await primeraVezMarcada(studioId));
}

export type RespuestaAcceso = { ok: true; resultado?: string } | { ok: false; error: string; status?: number; codigo?: string };

async function enviar(cuerpo: Record<string, unknown>): Promise<RespuestaAcceso> {
  try {
    const auth = await cabeceras();
    if (!auth) return { ok: false, error: 'Tu sesión ha caducado. Vuelve a entrar.' };
    const res = await fetch('/api/public/acceso-ficha', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(cuerpo),
    });
    const d = (await res.json().catch(() => null)) as { error?: string; resultado?: string; codigo?: string } | null;
    return res.ok ? { ok: true, resultado: d?.resultado } : { ok: false, error: d?.error ?? 'No se ha podido enviar. Inténtalo de nuevo.', status: res.status, codigo: d?.codigo };
  } catch {
    return { ok: false, error: 'No hay conexión. Inténtalo de nuevo.' };
  }
}

// Al pedir la ficha se aceptan las condiciones del estudio: `versionTexto` es lo que se ha podido leer y la firma, el
// nombre escrito. La hora y el texto que se guarda los pone el servidor.
const aceptacionDe = (nombre: string, versionTexto: string) => ({ fecha: new Date().toISOString(), firma: nombre, versionTexto });
export const pedirAcceso = (studioId: string, d: { nombre: string; telefono?: string }, versionTexto: string) =>
  enviar({ accion: 'solicitar', studioId, ...d, aceptacion: aceptacionDe(d.nombre, versionTexto) });
export const canjearInvitacion = (studioId: string, token: string, d: { nombre: string; telefono?: string }, versionTexto: string) =>
  enviar({ accion: 'canjear', studioId, token, ...d, aceptacion: aceptacionDe(d.nombre, versionTexto) });
export const anularAcceso = (studioId: string) => enviar({ accion: 'anular', studioId });
