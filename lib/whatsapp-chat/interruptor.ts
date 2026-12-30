// El interruptor de plataforma de las reservas por WhatsApp (`WHATSAPP_RESERVAS_ACTIVO`), puro para poder probarlo.
//
//   estudios:<id1>,<id2>  → solo esos estudios (así se hace un piloto)
//   1                     → todos los estudios
//   cualquier otra cosa   → apagado
//
// Hace falta la lista porque la casilla del menú la marca cada propietaria: con un encendido general, un piloto de un estudio
// quedaría abierto a cualquiera que la marcase. Además de esto, el estudio tiene que haber encendido el menú (`reservasMenu`).
import { estudiosDelInterruptor } from '../asistente/interruptor.ts';

/** ¿Está este estudio autorizado por la plataforma? */
export function reservasWhatsappAutorizadas(valor: string | undefined, studioId: string): boolean {
  if (valor === '1') return true;
  return !!studioId && !!estudiosDelInterruptor(valor)?.includes(studioId);
}

/** ¿Hay algún estudio autorizado? Para lo que aún no sabe de qué estudio se trata. */
export function reservasWhatsappEnAlguno(valor: string | undefined): boolean {
  return valor === '1' || !!estudiosDelInterruptor(valor)?.length;
}

/**
 * Lo que va DETRÁS del menú de la primera fase, cada cosa con su interruptor y todas apagadas de serie: se encienden
 * cuando superan sus pruebas. Mismo formato que arriba (`estudios:<id1>,<id2>` o `1`), y solo cuentan con el menú encendido.
 */
export function controlesWhatsapp(env: Record<string, string | undefined>, studioId: string): { pago: boolean; plazaFija: boolean } {
  return {
    pago: reservasWhatsappAutorizadas(env.WHATSAPP_PAGOS_ACTIVO, studioId),
    plazaFija: reservasWhatsappAutorizadas(env.WHATSAPP_PLAZA_FIJA_ACTIVO, studioId),
  };
}

/**
 * Quién puede conectar su número con «Conectar WhatsApp» (Embedded Signup). Mismo formato; apagado de serie. Con prefijo
 * NEXT_PUBLIC_ porque la leen el botón y el servidor: es el servidor el que cierra.
 */
export function altaWhatsappAutorizada(studioId: string): boolean {
  return reservasWhatsappAutorizadas(process.env.NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS, studioId);
}

/**
 * Qué fichas pueden unir su WhatsApp: solo las que el estudio ha verificado, una a una (ids separados por comas en
 * `WHATSAPP_VINCULACION_FICHAS`). Sin la variable, ninguna. El teléfono de una ficha puede no ser de su titular, así que
 * coincidir con él no basta.
 */
export const fichaVerificada = (valor: string | undefined, socioId: string): boolean =>
  !!socioId && (valor ?? '').split(',').some((v) => v.trim() === socioId);
