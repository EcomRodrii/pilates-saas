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
