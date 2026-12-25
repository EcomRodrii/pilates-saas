// Lo que hace la pantalla del escáner con cada respuesta, igual en las tres puertas que lo usan: el
// mostrador del panel (/calendario/pase), la lista de la instructora en la app del estudio y Tentare
// Manager (y el kiosco, cuando llegue). Quién puede qué lo decide siempre el servidor
// (`escanear-servidor.ts`); esto solo dice cómo queda la tarjeta después.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

import type { AccionAcceso, RespuestaDecision, RespuestaEscaneo } from './escanear-servidor.ts';

export type RespuestaAcceso<T> = { ok: true; datos: T } | { ok: false; error: string; sesionCaducada?: boolean };

/** A qué ruta va cada paso y con qué sesión: lo pone cada puerta (panel, app del estudio, Manager). */
export interface TransporteEscaneo {
  escanear(lectura: string, sesionId: string | null): Promise<RespuestaAcceso<RespuestaEscaneo>>;
  decidir(escaneoId: number, accion: AccionAcceso): Promise<RespuestaAcceso<RespuestaDecision>>;
  /** Solo donde se puede abrir la puerta del estudio (Kisi): el equipo, nunca la instructora. */
  abrirPuerta?(escaneoId: number): Promise<RespuestaAcceso<{ puerta: 'abierta' | 'fallo' }>>;
  /** Quitar la asistencia que acaba de marcar el escaneo (un QR prestado, la alumna equivocada). */
  deshacer?(r: RespuestaEscaneo): Promise<RespuestaAcceso<unknown>>;
}

/** Lo que contesta la cámara cuando ve un código que no es un QR de acceso (el de una caja, un cartel…). */
export const NO_ES_QR_DE_ACCESO = 'Ese código no es un QR de acceso. Pídele que abra Perfil → QR de acceso en su app.';

/**
 * Un 🟢 se cierra solo para leer a la siguiente de la cola. Nunca:
 * - «Ya había entrado»: un segundo escaneo de otra persona es la pista de un QR prestado.
 * - Con la puerta de Kisi por abrir: espera a que alguien pulse el botón.
 */
export function seCierraSolo(r: Pick<RespuestaEscaneo, 'veredicto' | 'motivo' | 'puerta'>): boolean {
  return r.veredicto === 'PERMITIDO' && r.motivo !== 'YA_ENTRO' && r.puerta !== 'disponible';
}

/**
 * La tarjeta tras decidir un 🟠: cuenta lo que ha pasado de verdad (aprobada sin plaza, clase ya
 * empezada…) y ya no ofrece decidir otra vez.
 */
export function aplicarDecision(r: RespuestaEscaneo, d: RespuestaDecision): RespuestaEscaneo {
  return {
    ...r,
    ...d,
    acciones: [],
    estadoReserva: d.veredicto === 'PERMITIDO' ? (d.asistenciaMarcada ? 'ASISTIDA' : 'CONFIRMADA') : r.estadoReserva,
  };
}

/** La tarjeta tras «Deshacer asistencia»: sigue dentro con su reserva, sin marcar. */
export function aplicarDeshacer(r: RespuestaEscaneo): RespuestaEscaneo {
  return { ...r, asistenciaMarcada: false, estadoReserva: 'CONFIRMADA' };
}

/** Cuánto se da por «la acabo de apuntar yo» el mismo QR, releído en el mismo aparato. */
export const MARGEN_REPETICION_MS = 15_000;

/** La última entrada que apuntó ESTE aparato. Vive en la pantalla: otro aparato no la conoce. */
export interface EntradaPropia { lectura: string; reservaId: string; en: number }

export function entradaApuntada(
  lectura: string, r: Pick<RespuestaEscaneo, 'motivo' | 'reservaId' | 'asistenciaMarcada'>, ahora: number,
): EntradaPropia | null {
  return r.asistenciaMarcada && r.motivo !== 'YA_ENTRO' && r.reservaId ? { lectura, reservaId: r.reservaId, en: ahora } : null;
}

/**
 * El servidor dice «ya había entrado» y fue este aparato, hace un momento y con este mismo QR: no es
 * una alerta. Solo cambia cómo se cuenta: la lectura ha pasado por el servidor, así que un QR sustituido,
 * otra reserva o una clase que ya no vale siguen contestando lo suyo.
 */
export function comoRepeticionPropia(
  propia: EntradaPropia | null, lectura: string, r: RespuestaEscaneo, ahora: number,
): RespuestaEscaneo {
  const esMia = !!propia && r.motivo === 'YA_ENTRO' && propia.lectura === lectura
    && propia.reservaId === r.reservaId && ahora - propia.en <= MARGEN_REPETICION_MS;
  return esMia ? { ...r, motivo: 'ENTRADA_REGISTRADA' } : r;
}

