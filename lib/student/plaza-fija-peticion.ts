'use client';

// Plaza fija desde la app de la alumna: PEDIR, nunca cambiar. La plaza real no se
// toca hasta que el estudio aprueba (`/api/public/plaza-fija`, migr 20260915231920).
//
// Mismo contrato que `confirmarReserva`: nunca lanza (cualquier fallo es un
// resultado que la pantalla sabe pintar), no manda `socioId` —sale del JWT— y,
// solo si el servidor dice que sí, invalida el catálogo para que la pantalla lo vea.

import { condicionesAceptadas, MENSAJE_CONDICIONES } from '@/lib/student/condiciones-pendientes';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { credencialesPortal } from '@/lib/student/sesion-portal-app';
import { credencialParaEscribir, fallo401, lecturaConSesion, type Fallo } from '@/lib/student/previsualizar-con-sesion';
import type { Pausa } from '@/lib/plazas-fijas-pausa';
import type { PlanClaseFija } from '@/lib/plazas-fijas-previsualizacion';

/** Por qué no se pudo, cuando no es un error de negocio: la hoja decide qué ofrecer (entrar, reintentar o nada). */
interface FalloDeAcceso {
  sesionCaducada?: boolean;
  /** `identidad`: esta cuenta no es socia de este estudio; `segundo-paso`: falta confirmarlo. Renovar la sesión no lo arregla. */
  bloqueo?: 'identidad' | 'segundo-paso';
  /** Sin conexión: se puede reintentar. */
  sinRed?: boolean;
}

function falloDeAcceso(f: Fallo, queDecir: { sesion: string; red: string }): { error: string } & FalloDeAcceso {
  if (f === 'identidad') return { error: 'Esta cuenta no es de este estudio. Entra con la cuenta con la que te diste de alta.', bloqueo: 'identidad' };
  if (f === 'segundo-paso') return { error: 'Falta confirmar tu segundo paso de seguridad para pedir esto.', bloqueo: 'segundo-paso' };
  if (f === 'sin-red' || f === 'red') return { error: queDecir.red, sinRed: true };
  return { error: queDecir.sesion, sesionCaducada: true };
}

export type ResultadoPeticionPlazaFija =
  /** `resuelta`: el estudio aprueba solo lo que pasa sus reglas y esta ya está DADA (con `mensaje`, lo que se le enseña). */
  | { ok: true; solicitudId: string | null; resuelta?: boolean; mensaje?: string }
  | ({ ok: false } & FalloDeAcceso & { error: string });

async function enviar(slug: string, cuerpo: Record<string, unknown>): Promise<ResultadoPeticionPlazaFija> {
  // Una ESCRITURA: la credencial se recupera ANTES de enviar si hace falta, pero la petición no se repite sola.
  const cred = await credencialParaEscribir(credencialesPortal);
  if (!cred.ok) return { ok: false, ...falloDeAcceso(cred.fallo, { sesion: 'Tu sesión ha caducado: vuelve a entrar para pedirlo.', red: 'Sin conexión: no se ha enviado. Comprueba tu conexión y vuelve a intentarlo.' }) };
  try {
    const res = await fetch('/api/public/plaza-fija', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cred.token}` },
      body: JSON.stringify(cuerpo),
    });
    const datos = (await res.json().catch(() => null)) as { solicitudId?: unknown; error?: unknown; resuelta?: unknown; mensaje?: unknown; codigo?: unknown } | null;
    if (res.status === 401) return { ok: false, ...falloDeAcceso(fallo401(datos), { sesion: 'Tu sesión ha caducado: vuelve a entrar para pedirlo.', red: '' }) };
    if (!res.ok) {
      // Los textos del servidor ya están escritos para ella («Ya has pedido esta plaza fija…»).
      return { ok: false, error: typeof datos?.error === 'string' && datos.error ? datos.error : 'No se ha podido enviar. Inténtalo de nuevo.' };
    }
    invalidarCatalogo(slug);
    // `resuelta` solo se cree si trae el texto que se le va a enseñar: «ya está dada» sin decir cuál no se pinta.
    const resuelta = datos?.resuelta === true && typeof datos.mensaje === 'string' && datos.mensaje !== '';
    return {
      ok: true, solicitudId: typeof datos?.solicitudId === 'string' ? datos.solicitudId : null,
      ...(resuelta ? { resuelta: true, mensaje: datos?.mensaje as string } : {}),
    };
  } catch {
    // Falló la red durante la petición: no se sabe si llegó, así que no se dice que sí.
    return { ok: false, error: 'Sin conexión: no sabemos si se ha enviado. Comprueba tu conexión y vuelve a mirar.' };
  }
}

/**
 * `duracionMeses`: cuánto tiempo la quiere (una de las cerradas); sin ella, sin fecha de fin. Va una DURACIÓN y no una fecha:
 * la fecha de fin la calcula el servidor.
 */
export const pedirPlazaFija = async (slug: string, studioId: string, sesionId: string, duracionMeses?: number | null): Promise<ResultadoPeticionPlazaFija> =>
  (await condicionesAceptadas())
    ? enviar(slug, { accion: 'solicitar_plaza', studioId, sesionId, ...(duracionMeses ? { duracionMeses } : {}) })
    : { ok: false, error: MENSAJE_CONDICIONES };

export const pedirPausaPlazaFija = (slug: string, studioId: string, plazaId: string, pausa: Pausa) =>
  enviar(slug, { accion: 'solicitar_pausa', studioId, plazaId, desde: pausa.desde, hasta: pausa.hasta });

export const anularPeticionPlazaFija = (slug: string, studioId: string, solicitudId: string) =>
  enviar(slug, { accion: 'cancelar_peticion', studioId, solicitudId });

export type ResultadoDejarPlazaFija =
  | { ok: true; plazas: number; canceladas: number; mantenidas: number; fallidas: number; sinDejar: number; sinAtribuir?: number; sinComprobar?: boolean }
  | ({ ok: false } & FalloDeAcceso & { error: string });

/**
 * Dejar su clase fija. Mismo contrato que el resto: nunca lanza, no manda `socioId` (sale del JWT) y solo invalida el
 * catálogo si el servidor dice que sí. Lo que cambia sale de SU respuesta, nunca del toque.
 */
export async function dejarPlazaFija(slug: string, studioId: string, plazaId: string): Promise<ResultadoDejarPlazaFija> {
  const cred = await credencialParaEscribir(credencialesPortal);
  if (!cred.ok) return { ok: false, ...falloDeAcceso(cred.fallo, { sesion: 'Tu sesión ha caducado: vuelve a entrar.', red: 'Sin conexión: no se ha dejado. Comprueba tu conexión y vuelve a intentarlo.' }) };
  try {
    const res = await fetch('/api/public/plaza-fija', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cred.token}` },
      body: JSON.stringify({ accion: 'dejar_plaza', studioId, plazaId }),
    });
    const d = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status === 401) return { ok: false, ...falloDeAcceso(fallo401(d), { sesion: 'Tu sesión ha caducado: vuelve a entrar.', red: '' }) };
    if (!res.ok) return { ok: false, error: typeof d?.error === 'string' && d.error ? d.error : 'No se ha podido dejar tu clase fija. Inténtalo de nuevo.' };
    invalidarCatalogo(slug);
    const n = (k: string) => (typeof d?.[k] === 'number' ? (d[k] as number) : 0);
    return { ok: true, plazas: n('plazas'), canceladas: n('canceladas'), mantenidas: n('mantenidas'), fallidas: n('fallidas'), sinDejar: n('sinDejar'), sinAtribuir: n('sinAtribuir'), sinComprobar: d?.sinComprobar === true };
  } catch {
    // Falló la red: no se sabe si llegó, así que no se dice que sí.
    return { ok: false, error: 'Sin conexión: no sabemos si se ha dejado. Comprueba tu conexión y vuelve a mirar.' };
  }
}

export type ResultadoPrevisualizacion =
  | { ok: true; plan: PlanClaseFija; aprobacion: 'INMEDIATA' | 'ESTUDIO'; grupo: { ocupadas: number; tope: number | null } }
  | ({ ok: false } & FalloDeAcceso & { error: string });

/**
 * Qué fechas se reservarían si pide la clase fija, cuáles no y por qué. Solo LEE (no reserva ni cobra, y no invalida el catálogo).
 * Mismo contrato que el resto: nunca lanza y no manda `socioId`.
 */
export async function previsualizarClaseFijaAlumna(slug: string, studioId: string, sesionId: string): Promise<ResultadoPrevisualizacion> {
  void slug;
  // Solo LEE, así que un primer 401 por la sesión se recupera y se repite UNA vez (ver `lecturaConSesion`).
  const r = await lecturaConSesion({
    credenciales: credencialesPortal,
    enviar: async (token) => {
      const res = await fetch('/api/public/plaza-fija', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ accion: 'previsualizar', studioId, sesionId }),
      });
      return { status: res.status, cuerpo: await res.json().catch(() => null) };
    },
  });
  const textos = { sesion: 'Tu sesión ha caducado: vuelve a entrar.', red: 'Sin conexión: no se han podido calcular las fechas.' };
  if (!r.ok) return { ok: false, ...falloDeAcceso(r.fallo, textos) };
  const d = r.cuerpo as { plan?: PlanClaseFija; aprobacion?: 'INMEDIATA' | 'ESTUDIO'; grupo?: { ocupadas: number; tope: number | null }; error?: unknown } | null;
  if (r.status < 200 || r.status >= 300 || !d?.plan) return { ok: false, error: typeof d?.error === 'string' && d.error ? d.error : 'No se han podido calcular las fechas. Inténtalo de nuevo.' };
  return { ok: true, plan: d.plan, aprobacion: d.aprobacion ?? 'ESTUDIO', grupo: d.grupo ?? { ocupadas: 0, tope: null } };
}
