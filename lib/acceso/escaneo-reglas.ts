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
  /** Volver a marcar una asistencia que se quitó. Siempre lo confirma quien escanea; nunca abre la puerta. */
  marcar?(r: RespuestaEscaneo): Promise<RespuestaAcceso<unknown>>;
}

/** Lo que contesta la cámara cuando ve un código que no es un QR de acceso (el de una caja, un cartel…). */
export const NO_ES_QR_DE_ACCESO = 'Ese código no es un QR de acceso. Pídele que abra Perfil → QR de acceso en su app.';

/**
 * Un 🟢 se cierra solo para leer a la siguiente de la cola. Nunca:
 * - «Ya había entrado»: un segundo escaneo de otra persona es la pista de un QR prestado.
 * - Con la puerta de Kisi por abrir: espera a que alguien pulse el botón.
 * - Con la asistencia por marcar: espera a que quien escanea decida.
 */
export function seCierraSolo(r: Pick<RespuestaEscaneo, 'veredicto' | 'motivo' | 'puerta' | 'porMarcar'>): boolean {
  return r.veredicto === 'PERMITIDO' && r.motivo !== 'YA_ENTRO' && !r.porMarcar && r.puerta !== 'disponible' && r.puerta !== 'fallo';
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

/** La tarjeta tras confirmar «Marcar asistencia»: ya consta, y la puerta queda como estaba. */
export function aplicarMarcado(r: RespuestaEscaneo): RespuestaEscaneo {
  return { ...r, porMarcar: false, asistenciaMarcada: true, estadoReserva: 'ASISTIDA' };
}

/** La tarjeta tras «Deshacer asistencia»: sigue dentro con su reserva, sin marcar. */
export function aplicarDeshacer(r: RespuestaEscaneo): RespuestaEscaneo {
  return { ...r, asistenciaMarcada: false, estadoReserva: 'CONFIRMADA' };
}

/**
 * ¿Ya se admitió antes a esta reserva aunque no figure como asistida? Pasa en las clases que no pasan
 * lista y tras «Deshacer asistencia». `filas`: sus lecturas admitidas, de la más antigua a la más nueva.
 * Una cuya asistencia falló no cuenta si la clase pasa lista: releer es como se reintenta.
 */
export function entradaPrevia(filas: { ocurrido_en: string; asistencia_marcada: boolean; motivo?: string | null }[], seLista: boolean): string | null {
  // Un «ya había entrado» anterior (lista marcada a mano) cuenta igual: quitarla después no rearma el QR.
  return filas.find((f) => !seLista || f.asistencia_marcada || f.motivo === 'YA_ENTRO')?.ocurrido_en ?? null;
}
