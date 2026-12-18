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

/**
 * Los ajustes para ENVIAR: solo si la lectura se confirmó. Una lectura fallida NO equivale a «encendido»: en los
 * envíos se devuelve `null` y no se contacta a nadie hasta poder leerlos.
 */
export function ajustesConfirmados(f: Parameters<typeof ajustesDeValoracion>[0], error: unknown): AjustesValoracion | null {
  if (error || !f) return null;
  return ajustesDeValoracion(f);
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

/**
 * Lo que contesta `registrar_valoracion` (la escritura atómica). Cualquier cosa que no sea una respuesta conocida,
 * o un error de la base de datos, es `error`: NUNCA se da por guardada una valoración que no lo está.
 */
export function interpretarRegistro(data: unknown, error: unknown): 'creada' | 'misma-sesion-ya-valorada' | 'combinacion-ya-valorada' | 'error' {
  if (error) return 'error';
  const r = (data as { resultado?: unknown } | null)?.resultado;
  if (r === 'creada') return 'creada';
  if (r === 'misma_sesion_ya_valorada') return 'misma-sesion-ya-valorada';
  if (r === 'combinacion_ya_valorada') return 'combinacion-ya-valorada';
  return 'error';
}

/**
 * ¿Se envía el correo AHORA? Se decide justo antes de enviar, con el estado y los ajustes de ese momento: una
 * petición ya valorada o descartada, apagada por el estudio, que la distribuye la app o que ya salió, no contacta.
 */
export function decidirEnvioCorreo(p: {
  solicitud: { estado: EstadoSolicitud; canal: 'APP' | 'CORREO'; correoEnviado: boolean } | null; ajustes: AjustesValoracion | null;
}): { enviar: true } | { enviar: false; motivo: 'sin-peticion' | 'ajustes-no-confirmados' | 'correo-apagado' | 'no-pendiente' | 'distribuye-la-app' | 'ya-enviado' } {
  if (!p.solicitud) return { enviar: false, motivo: 'sin-peticion' };
  if (!p.ajustes) return { enviar: false, motivo: 'ajustes-no-confirmados' };
  if (!p.ajustes.pedirPorEmail) return { enviar: false, motivo: 'correo-apagado' };
  if (p.solicitud.estado !== 'PENDIENTE') return { enviar: false, motivo: 'no-pendiente' };
  if (p.solicitud.canal !== 'CORREO') return { enviar: false, motivo: 'distribuye-la-app' };
  if (p.solicitud.correoEnviado) return { enviar: false, motivo: 'ya-enviado' };
  return { enviar: true };
}

/**
 * ¿El error es «falta el esquema» (la migración 20261218100000 aún no está aplicada)? El código puede publicarse
 * antes que la migración (Vercel construye `main` sin esperarla): entonces las valoraciones funcionan como antes,
 * sin la regla por combinación ni «Ahora no», y se activa solo en cuanto exista el esquema. Solo estos códigos:
 * cualquier otro error sigue siendo un error.
 */
export function esquemaPendiente(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return code === '42P01' || code === '42883' || code === 'PGRST205' || code === 'PGRST202';
}
