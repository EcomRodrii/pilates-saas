// ───────────────────────────────────────────────────────────
// Recuperación automática — las reglas, puras (sin red ni Supabase).
//
// Decide, para un estudio atascado, si TOCA mandar ahora, esperar o dejar de molestar. El servidor
// (`recuperacion-servidor.ts`) solo ejecuta lo que dice esto, y vuelve a preguntarlo justo antes de enviar.
// Reglas que mandan:
//   · Interruptor global apagado o estudio pausado: nada.
//   · Nada de madrugada ni de noche (hora del estudio, Madrid) ni en fin de semana: se espera, no se descarta.
//   · El mismo mensaje (estudio + tipo de bloqueo + canal) no se repite nunca; y como mucho UN correo de
//     recuperación por estudio cada 7 días, sea del tipo que sea.
//   · Un caso cerrado, contactado a mano o aplazado no se toca.
//   · WhatsApp solo con TODO: teléfono válido, consentimiento, canal de plataforma y plantilla aprobada. Hoy no
//     existe canal de plataforma, así que sale por correo (sin error).
// ───────────────────────────────────────────────────────────

import type { TipoBloqueo } from './motor.ts';

export const HORA_MIN = 9;
export const HORA_MAX = 20; // exclusiva
export const DIAS_ENTRE_CORREOS = 7;
export const MAX_ENVIOS_POR_PASADA = 5;

export type CanalRecuperacion = 'email' | 'whatsapp';
export type EstadoRecuperacion = 'pendiente' | 'enviado' | 'entregado' | 'fallido' | 'cancelado';

export interface CasoPrevio {
  tipo: TipoBloqueo;
  canal: CanalRecuperacion;
  estado: EstadoRecuperacion;
  creadoEn: string;
  gestion?: 'contactada' | 'aplazada' | 'cerrada' | null;
  aplazadaHasta?: string | null;
}

export type Decision =
  | { accion: 'enviar' }
  | { accion: 'esperar'; razon: 'fuera_de_hora' | 'fin_de_semana' | 'aplazada' | 'frecuencia' }
  | { accion: 'no'; razon: 'apagado' | 'pausado' | 'repetido' | 'gestionado' | 'sin_correo' };

/** Hora y día de la semana (0 = domingo) en Madrid. */
export function horaEnMadrid(ahora: Date): { hora: number; dia: number; fecha: string } {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(ahora).map(x => [x.type, x.value]));
  const dias = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return { hora: Number(p.hour), dia: dias.indexOf(p.weekday as string), fecha: `${p.year}-${p.month}-${p.day}` };
}

export function decidirEnvio(p: {
  tipo: TipoBloqueo;
  ahora: Date;
  global: boolean;
  pausado: boolean;
  tieneCorreo: boolean;
  previos: readonly CasoPrevio[];
}): Decision {
  if (!p.global) return { accion: 'no', razon: 'apagado' };
  if (p.pausado) return { accion: 'no', razon: 'pausado' };
  if (!p.tieneCorreo) return { accion: 'no', razon: 'sin_correo' };
  const { hora, dia, fecha } = horaEnMadrid(p.ahora);
  // Gestión manual: manda sobre cualquier automatismo.
  for (const c of p.previos) {
    if (c.gestion === 'cerrada' || c.gestion === 'contactada') return { accion: 'no', razon: 'gestionado' };
    if (c.gestion === 'aplazada' && c.aplazadaHasta && fecha <= c.aplazadaHasta) return { accion: 'esperar', razon: 'aplazada' };
  }
  if (p.previos.some(c => c.tipo === p.tipo && c.canal === 'email' && c.estado !== 'cancelado')) return { accion: 'no', razon: 'repetido' };
  const limite = p.ahora.getTime() - DIAS_ENTRE_CORREOS * 86_400_000;
  if (p.previos.some(c => c.canal === 'email' && (c.estado === 'enviado' || c.estado === 'entregado') && Date.parse(c.creadoEn) > limite)) {
    return { accion: 'esperar', razon: 'frecuencia' };
  }
  if (dia === 0 || dia === 6) return { accion: 'esperar', razon: 'fin_de_semana' };
  if (hora < HORA_MIN || hora >= HORA_MAX) return { accion: 'esperar', razon: 'fuera_de_hora' };
  return { accion: 'enviar' };
}

/** Los canales posibles. El correo siempre; WhatsApp solo con todo lo exigido (hoy no hay canal de plataforma). */
export function canalesDisponibles(p: {
  telefonoValido: boolean; consentimientoWhatsapp: boolean; canalPlataforma: boolean; plantillaAprobada: boolean;
}): CanalRecuperacion[] {
  const canales: CanalRecuperacion[] = ['email'];
  if (p.telefonoValido && p.consentimientoWhatsapp && p.canalPlataforma && p.plantillaAprobada) canales.push('whatsapp');
  return canales;
}

/** Cómo termina un caso abierto: volvió la persona (hay una acción real posterior al envío) o ya resolvió la tarea. */
export function resolucionDe(p: { enviadoEn: string | null; ultimaAccion: string | null; sigueBloqueado: boolean }): 'volvio' | 'tarea_hecha' | null {
  if (!p.sigueBloqueado) return 'tarea_hecha';
  if (p.enviadoEn && p.ultimaAccion && Date.parse(p.ultimaAccion) > Date.parse(p.enviadoEn)) return 'volvio';
  return null;
}

/** El estado de entrega que dice un evento de Resend (`email.delivered`, `email.bounced`…); `null` si no importa. */
export function estadoDeEventoResend(evento: unknown): { mensajeId: string; estado: 'entregado' | 'fallido' } | null {
  if (!evento || typeof evento !== 'object') return null;
  const e = evento as { type?: unknown; data?: { email_id?: unknown } };
  const id = e.data?.email_id;
  if (typeof id !== 'string' || !id) return null;
  if (e.type === 'email.delivered') return { mensajeId: id, estado: 'entregado' };
  if (e.type === 'email.bounced' || e.type === 'email.complained' || e.type === 'email.suppressed') return { mensajeId: id, estado: 'fallido' };
  return null;
}

/** Métricas de recuperación a partir de los casos (para /interno). */
export interface CasoMetrica {
  tipo: TipoBloqueo; canal: CanalRecuperacion; estado: EstadoRecuperacion;
  enviadoEn: string | null; resueltoEn: string | null; resolucion: 'volvio' | 'tarea_hecha' | 'manual' | null;
}
export function metricasRecuperacion(casos: readonly CasoMetrica[]) {
  const enviados = casos.filter(c => c.estado === 'enviado' || c.estado === 'entregado');
  const recuperados = enviados.filter(c => c.resueltoEn && (c.resolucion === 'volvio' || c.resolucion === 'tarea_hecha'));
  const horas = recuperados.map(c => (Date.parse(c.resueltoEn!) - Date.parse(c.enviadoEn!)) / 3_600_000).filter(h => h >= 0);
  const porTipo: Record<string, { enviados: number; recuperados: number }> = {};
  for (const c of enviados) {
    const t = (porTipo[c.tipo] ??= { enviados: 0, recuperados: 0 });
    t.enviados++;
    if (recuperados.includes(c)) t.recuperados++;
  }
  return {
    enviados: enviados.length,
    recuperados: recuperados.length,
    // «—» si aún no se ha enviado nada: nunca 0 % por falta de datos.
    reengagementPct: enviados.length ? Math.round((recuperados.length / enviados.length) * 100) : null,
    horasMediasHastaRecuperar: horas.length ? Math.round(horas.reduce((a, b) => a + b, 0) / horas.length) : null,
    porTipo,
  };
}

// ── Acciones de /interno ─────────────────────────────────────────────────────

export type AccionRecuperacion =
  | { accion: 'interruptor'; activar: boolean }
  | { accion: 'pausar'; studioId: string; pausar: boolean }
  | { accion: 'gestionar'; id: string; gestion: 'contactada' | 'aplazada' | 'cerrada'; dias?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_DIAS_APLAZAR_CASO = 30;

export function leerAccionRecuperacion(x: unknown): AccionRecuperacion | null {
  if (!x || typeof x !== 'object') return null;
  const b = x as Record<string, unknown>;
  if (b.accion === 'interruptor' && typeof b.activar === 'boolean') return { accion: 'interruptor', activar: b.activar };
  if (b.accion === 'pausar' && typeof b.studioId === 'string' && b.studioId.length > 0 && b.studioId.length <= 80 && typeof b.pausar === 'boolean') {
    return { accion: 'pausar', studioId: b.studioId, pausar: b.pausar };
  }
  if (b.accion === 'gestionar' && typeof b.id === 'string' && UUID.test(b.id) && (b.gestion === 'contactada' || b.gestion === 'aplazada' || b.gestion === 'cerrada')) {
    if (b.gestion !== 'aplazada') return { accion: 'gestionar', id: b.id, gestion: b.gestion };
    const n = typeof b.dias === 'number' && Number.isFinite(b.dias) ? Math.trunc(b.dias) : 7;
    return { accion: 'gestionar', id: b.id, gestion: 'aplazada', dias: Math.min(MAX_DIAS_APLAZAR_CASO, Math.max(1, n)) };
  }
  return null;
}
