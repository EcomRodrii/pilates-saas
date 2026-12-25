'use client';

// Tentare Manager: lo que piden las pantallas de quien lleva el estudio (Cobros, Equipo, Informes y «Para decidir»).
//
// El dinero va por su ruta (`/api/gestion/negocio`, solo la propietaria). El equipo, las sustituciones y lo que
// espera una decisión, por las del panel, que ya deciden por rol qué manda a cada quien: aquí no se repite nada.
// Todo esto lleva importes o nombres: no se guarda en el dispositivo.

import { comprobar, ErrorGestion, leerAgenda, llamar, post, type ClaseGestion, type SesionGestion } from '@/lib/gestion/cliente';
import { quienCubre, type Candidata, type FilaRanking, type QuienCubre } from '@/lib/gestion/cubrir-reglas';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import type { CobrosNegocio, InformesNegocio, PortadaNegocio } from '@/lib/gestion/negocio-reglas';
import type { MiembroCompleto } from '@/lib/equipo-tarjetas';
import type { EstadoEstudio, LineaEstado } from '@/lib/estado-estudio';
import type { AusenciaInstructora } from '@/lib/api-client';
import type { ContactoFila } from '@/lib/sustituciones/traza';
import { mensajeSeguro } from '@/lib/errores';
import { hoyISO } from '@/lib/student/formato';

export type { Candidata, CobrosNegocio, InformesNegocio, LineaEstado, MiembroCompleto, PortadaNegocio };

async function negocio<T>(s: SesionGestion, que: 'portada' | 'cobros' | 'informes'): Promise<T> {
  const res = await post('/api/gestion/negocio', { que });
  comprobar(res, `gestion/negocio:${que}`);
  const d = await res.json() as T & { studioId: string };
  // La sede activa es de la persona, no del móvil: si la cambió en el ordenador, este dinero ya es de la otra.
  // Antes que enseñarlo con el nombre equivocado, Manager arranca de nuevo; mientras, la pantalla sigue cargando.
  if (d.studioId !== s.studioId) { window.location.assign(INICIO_MANAGER); return new Promise<never>(() => {}); }
  return d;
}
export const leerPortada = (s: SesionGestion) => negocio<PortadaNegocio>(s, 'portada');
export const leerCobros = (s: SesionGestion) => negocio<CobrosNegocio>(s, 'cobros');
export const leerInformes = (s: SesionGestion) => negocio<InformesNegocio>(s, 'informes');

async function leer<T>(ruta: string): Promise<T> {
  const res = await llamar(ruta);
  comprobar(res, ruta);
  return await res.json() as T;
}

/** Lo que espera una decisión, ya filtrado por el rol de quien pregunta. */
export async function leerDecidir(): Promise<LineaEstado[]> {
  const d = await leer<Partial<EstadoEstudio>>('/api/estado-estudio');
  return d.aplica && Array.isArray(d.decidir) ? d.decidir : [];
}

/** Quién trabaja en el estudio. Quien ya no está no sale: su ficha sigue en el panel. */
export async function leerEquipo(): Promise<MiembroCompleto[]> {
  const d = await leer<{ items?: MiembroCompleto[] }>('/api/equipo/tarjetas');
  return (d.items ?? []).filter((m) => m.activo);
}

export interface Ausencia { id: string; tipo: AusenciaInstructora['tipo']; desde: string; hasta: string }

/** Las ausencias de una persona que no han terminado, la más cercana primero. */
export async function leerAusenciasDe(instructorId: string): Promise<Ausencia[]> {
  const d = await leer<{ items?: AusenciaInstructora[] }>(`/api/equipo/ausencias?instructorId=${encodeURIComponent(instructorId)}`);
  const hoy = hoyISO();
  return (d.items ?? [])
    .filter((a) => a.instructorId === instructorId && a.hasta >= hoy)
    .sort((a, b) => a.desde.localeCompare(b.desde))
    .map(({ id, tipo, desde, hasta }) => ({ id, tipo, desde, hasta }));
}

/** Una clase que se ha quedado sin quien la dé. */
export interface PorCubrir extends QuienCubre {
  id: string;
  sesionId: string;
  inicio: string;
  /** La clase, si se ha podido leer su día. */
  clase: ClaseGestion | null;
  /** Se le ha preguntado a alguien y aún no ha contestado. */
  preguntando: boolean;
}

const EN_JUEGO = ['buscando', 'pendiente_aprobacion', 'contactando', 'agotada'];
/** Días distintos de los que se lee la clase: más allá se enseña solo la hora. */
const MAX_DIAS = 5;

export async function leerPorCubrir(s: SesionGestion): Promise<PorCubrir[]> {
  const d = await leer<{ sustituciones?: Array<{
    id: string; estado: string; sesion_id: string; ranking: FilaRanking[] | null;
    sustitucion_contactos?: ContactoFila[];
    sesiones: { inicio: string; cancelada: boolean } | null;
  }> }>('/api/sustituciones');
  const ahora = Date.now();
  const vivas = (d.sustituciones ?? [])
    .filter((x) => EN_JUEGO.includes(x.estado) && x.sesiones && !x.sesiones.cancelada && Date.parse(x.sesiones.inicio) > ahora)
    .sort((a, b) => a.sesiones!.inicio.localeCompare(b.sesiones!.inicio));
  const dias = [...new Set(vivas.map((x) => hoyISO(new Date(x.sesiones!.inicio))))].slice(0, MAX_DIAS);
  // Sin el nombre de la clase la fila sigue valiendo (hora y candidatas): que falle un día no tapa las demás.
  const clases = new Map((await Promise.all(dias.map((dia) => leerAgenda(s, dia, dia).catch(() => [])))).flat().map((c) => [c.id, c]));
  return vivas.map((x) => ({
    id: x.id, sesionId: x.sesion_id, inicio: x.sesiones!.inicio, clase: clases.get(x.sesion_id) ?? null, preguntando: x.estado === 'contactando',
    ...quienCubre(x.ranking, x.sustitucion_contactos ?? []),
  }));
}

const SIN_RESPUESTA = 'Se ha cortado antes de saber si se ha confirmado. Si la clase sigue aquí, vuelve a intentarlo.';

/**
 * Deja la clase a nombre de esa persona (y se lo avisa). Es la confirmación del panel: una sola gana.
 * El servidor confirma antes de mandar los avisos, así que un corte o un fallo suyo no quiere decir que no se haya
 * hecho: no se afirma, y quien llama vuelve a leer la lista.
 */
export async function confirmarSustituta(sustitucionId: string, instructorId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await llamar('/api/sustituciones', { method: 'PATCH', body: JSON.stringify({ action: 'confirmar', sustitucionId, instructorId }) });
    if (res.ok) return { ok: true };
    if (res.status >= 500) return { ok: false, error: SIN_RESPUESTA };
    const d = await res.json().catch(() => null) as { error?: string } | null;
    return { ok: false, error: mensajeSeguro(d?.error, 'No se ha podido confirmar. Vuelve a intentarlo.') };
  } catch (e) {
    return { ok: false, error: e instanceof ErrorGestion && e.tipo === 'sin-sesion' ? 'Tu sesión ha caducado. Vuelve a entrar.' : SIN_RESPUESTA };
  }
}
