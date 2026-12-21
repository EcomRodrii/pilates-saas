// Una LECTURA (la vista previa de la Clase fija) que sobrevive a una sesión que no estaba lista al salir la petición.
// Reglas:
//  · Antes de enviar, si hay sesión guardada pero sin renovar, se espera a recuperarla; no sale sin credencial.
//  · Un primer 401 por la SESIÓN se recupera y se repite UNA vez (solo lectura: no reserva ni cobra).
//  · 401 por identidad (no es socia de este estudio) o por segundo paso: no se reintenta ni se «arregla» renovando.
//  · Nunca se reintenta nada más de una vez, y las escrituras no pasan por aquí.

import type { Credencial, ResultadoRecuperar } from './sesion-portal.ts';

export interface Credenciales {
  leer(): Promise<Credencial>;
  recuperar(o?: { forzar?: boolean }): Promise<ResultadoRecuperar>;
}

export type Fallo = 'sesion' | 'identidad' | 'segundo-paso' | 'sin-red' | 'red';
export type ResultadoConSesion = { ok: true; status: number; cuerpo: unknown } | { ok: false; fallo: Fallo };

export interface Peticion {
  credenciales: Credenciales;
  /** Envía con ese token. Lanza solo si falla la red. */
  enviar(token: string): Promise<{ status: number; cuerpo: unknown }>;
}

/** Por qué el servidor dijo 401: `codigo` de `/api/public/plaza-fija`. Sin código (servidor antiguo) = la sesión. */
export function fallo401(cuerpo: unknown): Fallo {
  const codigo = cuerpo && typeof cuerpo === 'object' ? (cuerpo as { codigo?: unknown }).codigo : undefined;
  return codigo === 'no-es-socia' ? 'identidad' : codigo === 'segundo-paso' ? 'segundo-paso' : 'sesion';
}

async function enviarSeguro(p: Peticion, token: string): Promise<{ status: number; cuerpo: unknown } | null> {
  try { return await p.enviar(token); } catch { return null; }
}

/** Credencial lista para ESCRIBIR: se recupera si hace falta, pero la escritura nunca se repite. */
export async function credencialParaEscribir(c: Credenciales): Promise<{ ok: true; token: string } | { ok: false; fallo: Fallo }> {
  let cred = await c.leer();
  if (cred.estado === 'recuperable') {
    const r = await c.recuperar();
    if (!r.ok) return { ok: false, fallo: r.motivo === 'sin-red' ? 'sin-red' : 'sesion' };
    cred = { estado: 'lista', token: r.token };
  }
  return cred.estado === 'lista' ? { ok: true, token: cred.token } : { ok: false, fallo: 'sesion' };
}

export async function lecturaConSesion(p: Peticion): Promise<ResultadoConSesion> {
  const previa = await credencialParaEscribir(p.credenciales);
  if (!previa.ok) return { ok: false, fallo: previa.fallo };

  const primera = await enviarSeguro(p, previa.token);
  if (!primera) return { ok: false, fallo: 'red' };
  if (primera.status !== 401) return { ok: true, ...primera };

  const motivo = fallo401(primera.cuerpo);
  if (motivo !== 'sesion') return { ok: false, fallo: motivo };

  // Un primer 401 por la sesión: se renueva de verdad (aunque el token que salió pareciera bueno) y se repite UNA vez.
  const r = await p.credenciales.recuperar({ forzar: true });
  if (!r.ok) return { ok: false, fallo: r.motivo === 'sin-red' ? 'sin-red' : 'sesion' };
  const segunda = await enviarSeguro(p, r.token);
  if (!segunda) return { ok: false, fallo: 'red' };
  if (segunda.status === 401) return { ok: false, fallo: fallo401(segunda.cuerpo) };
  return { ok: true, ...segunda };
}
