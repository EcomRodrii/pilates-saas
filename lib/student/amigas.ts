'use client';

import { portalAuthHeader } from '@/lib/student/api-publica';
import { LATIDO_MS, type Conexion } from '@/lib/student/amigas-reglas';
import type { Invitacion } from '@/lib/social/invitaciones-clase';

export type { Invitacion };

// «Amigas» en el navegador: leer y pedir al servidor, sin decidir nada aquí.

export interface ClaseDeAmiga { sesionId: string; inicio: string; clase: string; vaisJuntas?: boolean }
export type Adorno = { color: string | null; marco: string | null; titulo: string | null } | null;
export interface Amiga { adorno?: Adorno; id: string; socioId: string; nombre: string; conexion: Conexion | null; clases: ClaseDeAmiga[] | null }
export interface MisAjustes { verMisClases: boolean; salirEnQuienVa: boolean; mostrarConexion: boolean }
export type Amigas =
  | { activo: false }
  | { activo: true; yo: MisAjustes; codigo: string; miNombreUsuario: string | null; misClases?: ClaseDeAmiga[]; invitaciones?: Invitacion[]; solicitudes: { id: string; nombre: string }[]; enviadas: { id: string; nombre: string }[]; amigas: Amiga[] };

export interface QuienVa { activo: boolean; companeras: { socioId: string; nombre: string; amiga: boolean; adorno?: Adorno }[]; otrasSinNombre: number }

type Resultado = { ok: true; estado?: string } | { ok: false; error: string };

// Perfil, Amigas y la ficha de cada clase piden lo mismo: se comparte durante
// medio minuto (por persona, no solo por estudio) y cualquier cambio lo tira.
const CACHE_MS = 30_000;
const cache = new Map<string, { cuando: number; datos: Promise<Amigas> }>();

export function invalidarAmigas(): void { cache.clear(); }

export async function getAmigas(studioId: string): Promise<Amigas> {
  const auth = await portalAuthHeader();
  const clave = `${studioId}:${auth.Authorization ?? ''}`;
  const guardado = cache.get(clave);
  if (guardado && Date.now() - guardado.cuando < CACHE_MS) return guardado.datos;
  const datos = (async () => {
    const res = await fetch(`/api/public/social/amigas?studioId=${encodeURIComponent(studioId)}`, { headers: auth });
    if (!res.ok) throw Object.assign(new Error('No se han podido cargar tus amigas.'), { status: res.status });
    return (await res.json()) as Amigas;
  })();
  cache.set(clave, { cuando: Date.now(), datos });
  datos.catch(() => cache.delete(clave));
  return datos;
}

/** `null` = no se pudo leer: la ficha de la clase no pinta el bloque. */
export async function getQuienVa(studioId: string, sesionId: string): Promise<QuienVa | null> {
  try {
    const res = await fetch(`/api/public/social/clase/${encodeURIComponent(sesionId)}?studioId=${encodeURIComponent(studioId)}`, { headers: await portalAuthHeader() });
    return res.ok ? ((await res.json()) as QuienVa) : null;
  } catch {
    return null;
  }
}

async function enviar(url: string, cuerpo: Record<string, unknown>): Promise<Resultado> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) }, body: JSON.stringify(cuerpo) });
    const d = (await res.json().catch(() => null)) as { error?: string; estado?: string } | null;
    cache.clear();
    return res.ok ? { ok: true, estado: d?.estado } : { ok: false, error: d?.error ?? 'No se ha podido guardar.' };
  } catch {
    return { ok: false, error: 'Sin conexión. Inténtalo de nuevo.' };
  }
}

const RUTA = '/api/public/social/amigas';
export const guardarAjustes = (studioId: string, cambios: Partial<MisAjustes>) => enviar(RUTA, { studioId, accion: 'ajustes', ...cambios });
/** Rechazar, retirar una solicitud o quitar a una amiga. */
export const quitarAmiga = (studioId: string, id: string) => enviar(RUTA, { studioId, accion: 'quitar', id });
export const pedirPorEnlace = (studioId: string, codigo: string) => enviar(RUTA, { studioId, accion: 'enlace', codigo });
export const avisarAmiga = (studioId: string, amigaSocioId: string, sesionId: string) => enviar(RUTA, { studioId, accion: 'avisar', amigaSocioId, sesionId });
export const noPuedoIr = (studioId: string, id: string) => enviar(RUTA, { studioId, accion: 'no_puedo', id });
export const aceptarAmiga = (studioId: string, id: string) => enviar(`/api/public/social/companeras/${encodeURIComponent(id)}/aceptar`, { studioId });
export const pedirAmistad = (studioId: string, destinatariaSocioId: string) => enviar('/api/public/social/companeras', { studioId, destinatariaSocioId });

/** Una vez cada pocos minutos como mucho, aunque se cambie de pantalla sin parar. */
export async function latir(studioId: string): Promise<void> {
  const clave = `tentare:latido:${studioId}`;
  try {
    if (Date.now() - Number(localStorage.getItem(clave) ?? 0) < LATIDO_MS - 15_000) return;
    const auth = await portalAuthHeader();
    if (!auth.Authorization) return;
    localStorage.setItem(clave, String(Date.now()));
    await fetch(RUTA, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ studioId, accion: 'latido' }) });
  } catch { /* sin red o sin almacenamiento: no pasa nada */ }
}
export const pedirPorUsuario = (studioId: string, nombreUsuario: string) => enviar(RUTA, { studioId, accion: 'usuario', nombreUsuario });
export const bloquearAmiga = (studioId: string, id: string) => enviar(`/api/public/social/companeras/${encodeURIComponent(id)}/bloquear`, { studioId });
/** Reportar también bloquea. */
export const reportarAmiga = (studioId: string, id: string, detalle: string) => enviar(`/api/public/social/companeras/${encodeURIComponent(id)}/reportar`, { studioId, detalle });
