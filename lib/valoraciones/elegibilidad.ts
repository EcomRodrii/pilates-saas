// ¿Se le pide valorar? Una sola regla para los DOS canales (la app y el correo). Sin imports ni `@/`
// (ver reglas.ts): lo prueba `node --test`.
//
// Cada cliente valora UNA vez cada combinación (estudio, tipo de clase, profesional):
//   Reformer con María → se pide · Reformer con Juana → se pide · Mat con Juana → se pide
//   el siguiente Mat con Juana → NO · el siguiente Reformer con Juana → NO · Mat con María → se pide
// La combinación se reclama de verdad en la base de datos (`valoraciones_solicitudes`, UNIQUE): aquí solo
// se decide, con lo que la base de datos ya sabe.

export type EstadoSolicitud = 'PENDIENTE' | 'VALORADA' | 'DESCARTADA';

export interface Combinacion { studioId: string; socioId: string; tipoClaseId: string | null; instructorId: string | null }

/** La clave estable de una combinación; `null` si falta el tipo o el profesional (no se puede pedir). */
export function claveCombinacion(c: Combinacion): string | null {
  if (!c.tipoClaseId || !c.instructorId) return null;
  return [c.studioId, c.socioId, c.tipoClaseId, c.instructorId].join('|');
}

export type MotivoNoPedir = 'no-asistio' | 'sin-tipo-o-profesional' | 'ya-pedida' | 'ya-valorada' | 'descartada';

export interface SolicitudExistente { estado: EstadoSolicitud }

/**
 * Pedirla o no. `existente`: la fila de esa combinación, si ya hay (la haya pedido el correo o la app).
 * Solo se pide tras una asistencia efectiva (`ASISTIDA`), nunca por una reserva confirmada.
 */
export function decidirPeticion(p: {
  estadoReserva: string | null | undefined; combinacion: Combinacion; existente: SolicitudExistente | null;
}): { pedir: true } | { pedir: false; motivo: MotivoNoPedir } {
  if (p.estadoReserva !== 'ASISTIDA') return { pedir: false, motivo: 'no-asistio' };
  if (!claveCombinacion(p.combinacion)) return { pedir: false, motivo: 'sin-tipo-o-profesional' };
  if (!p.existente) return { pedir: true };
  if (p.existente.estado === 'VALORADA') return { pedir: false, motivo: 'ya-valorada' };
  if (p.existente.estado === 'DESCARTADA') return { pedir: false, motivo: 'descartada' };
  return { pedir: false, motivo: 'ya-pedida' };
}

/** Los dos ajustes del estudio, leídos de la misma forma por el correo y por la app. `undefined`/`null` = encendido (como hasta ahora). */
export interface AjustesValoracion { pedirPorEmail: boolean; pedirEnApp: boolean }

export function ajustesDeValoracion(f: { pedir_valoracion_por_email?: boolean | null; app_pide_valoracion?: boolean | null } | null | undefined): AjustesValoracion {
  return { pedirPorEmail: f?.pedir_valoracion_por_email !== false, pedirEnApp: f?.app_pide_valoracion !== false };
}

/** Ningún canal: el estudio no pide valoraciones de ninguna forma. */
export const sinValoraciones = (a: AjustesValoracion): boolean => !a.pedirPorEmail && !a.pedirEnApp;

/**
 * ¿Sigue la petición abierta para el canal? Una petición que ya está VALORADA o DESCARTADA no se vuelve a
 * ofrecer en NINGÚN canal; una PENDIENTE solo mientras dure su ventana (la de la app y la del correo son
 * la misma: desde que terminó la clase).
 */
export function peticionAbierta(s: { estado: EstadoSolicitud; finClaseMs: number }, ahoraMs: number, ventanaMs: number): boolean {
  return s.estado === 'PENDIENTE' && Number.isFinite(s.finClaseMs) && s.finClaseMs <= ahoraMs && ahoraMs - s.finClaseMs < ventanaMs;
}
