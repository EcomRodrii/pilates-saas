'use client';

// Lo que el equipo decide de UNA clase desde Tentare Manager: quitar a alguien, aprobar una reserva, dar la plaza
// libre a la espera y decir quién la da. Ninguna ruta es nueva: son las del calendario del panel, con su permiso.
//
// Sin respuesta no es «no»: la petición puede haber entrado. Se dice así y quien llama vuelve a leer la clase.

import { ErrorGestion, guardar, post, comprobar } from '@/lib/gestion/cliente';
import { mensajeSeguro } from '@/lib/errores';
import { textoAlAsignar, textoAlQuitar, type RespuestaAlQuitar } from '@/lib/gestion/clase-reglas';
import { resultadoDecisionReserva } from '@/lib/reservas-por-aprobar';
import type { MarcaReserva } from '@/lib/plazas-fijas-cancelacion';

export type Hecho = { ok: true; texto: string } | {
  ok: false; error: string; sesionCaducada?: true;
  /** El motivo, si el servidor lo da aparte del texto. */
  codigo?: string;
};

const CADUCADA: Hecho = { ok: false, error: 'Tu sesión ha caducado. Vuelve a entrar.', sesionCaducada: true };
const SIN_CONFIRMAR = 'No sabemos si se ha hecho: se ha cortado antes. Mira cómo ha quedado la clase antes de repetirlo.';

/** Una escritura y lo que se dice después. Un corte o un fallo del servidor no es un «no»: `sinConfirmar` dice qué hacer. */
export async function escribir(
  ruta: string, cuerpo: unknown, respaldo: string, bien: (d: Record<string, unknown>) => string, sinConfirmar = SIN_CONFIRMAR,
): Promise<Hecho> {
  let res: Response;
  try {
    res = await guardar(ruta, cuerpo);
  } catch (e) {
    return e instanceof ErrorGestion && e.tipo === 'sin-sesion' ? CADUCADA : { ok: false, error: sinConfirmar };
  }
  if (res.status === 401) return CADUCADA;
  if (res.status >= 500) return { ok: false, error: sinConfirmar };
  const d = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok || !d) return { ok: false, error: mensajeSeguro(d?.error, respaldo), ...(typeof d?.codigo === 'string' ? { codigo: d.codigo } : {}) };
  return { ok: true, texto: bien(d) };
}

/** `siSigue`: cómo la vio quien pulsa. Si alguien la ha marcado o movido a la vez, el servidor no la quita. */
export const quitarDeClase = (reservaId: string, siSigue: 'CONFIRMADA' | 'LISTA_ESPERA', marca: MarcaReserva) =>
  escribir('/api/reservas/cancelar', { reservaId, siSigue }, 'No se ha podido quitar. Vuelve a intentarlo.',
    (d) => textoAlQuitar(d as RespuestaAlQuitar, siSigue, marca));

export const ofrecerPlaza = (sesionId: string) =>
  escribir('/api/reservas/ofrecer-plaza', { sesionId }, 'No se ha podido ofrecer la plaza.',
    (d) => (d.resultado === 'confirmada' ? 'La siguiente de la espera ya tiene su plaza.' : 'Plaza ofrecida: esperamos a que la acepte.'));

export const asignarClase = (sesionId: string, quien: { id: string; nombre: string }) =>
  escribir('/api/sustituciones', { sesionId, asignarA: quien.id }, 'No se ha podido cambiar. La clase sigue como estaba.',
    (d) => textoAlAsignar(quien.nombre, d.alumnas));

/** Aprobar o rechazar. Lo que se dice es cómo ha quedado de verdad (la clase pudo llenarse mientras esperaba). */
export async function decidirReserva(reservaId: string, aprobar: boolean): Promise<Hecho> {
  let respuesta = { status: 0, body: null as unknown };
  try {
    const res = await guardar('/api/reservas/resolver-pendiente', { reservaId, aprobar });
    if (res.status === 401) return CADUCADA;
    respuesta = { status: res.status, body: await res.json().catch(() => null) };
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return CADUCADA;
  }
  if (respuesta.status === 0 || respuesta.status >= 500) return { ok: false, error: SIN_CONFIRMAR };
  const r = resultadoDecisionReserva(aprobar, respuesta);
  return r.quitar && !r.error ? { ok: true, texto: r.mensaje } : { ok: false, error: r.mensaje };
}

export interface ReservaPorDecidir { reservaId: string; sesionId: string; nombre: string; clase: string; inicio: string }

/** Las reservas del estudio que esperan un sí o un no, de la clase más cercana a la más lejana. */
export async function leerPorAprobar(): Promise<ReservaPorDecidir[]> {
  const res = await post('/api/gestion/lista', { accion: 'por-aprobar' });
  comprobar(res, 'gestion/lista:por-aprobar');
  return ((await res.json()) as { porAprobar: ReservaPorDecidir[] }).porAprobar;
}
