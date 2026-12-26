// Coexistencia (el estudio conserva la app WhatsApp Business en su móvil). PURO: sin base de datos ni red.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
import { reservasWhatsappAutorizadas } from './whatsapp-chat/interruptor.ts';

/** Meta da 24 h para pedir contactos e historial; pasado el plazo hay que dar de baja y repetir el alta. */
export const PLAZO_SINCRONIZACION_MS = 24 * 3_600_000;

/** Las dos peticiones y dónde se anota cada una. */
export const SINCRONIZACIONES = [['smb_app_state_sync', 'sincContactos'], ['history', 'sincHistorial']] as const;

/** Pedir la sincronización hace que los contactos pasen por el servidor: apagado de serie, mismo formato que los demás. */
export const sincronizacionAutorizada = (studioId: string) => reservasWhatsappAutorizadas(process.env.WHATSAPP_COEX_SYNC, studioId);

/** Solo las altas hechas con esta versión (`conectadoEn`) y en las que el móvil puede seguir usándose. */
export const conectadoEnCoexistencia = (c: Record<string, string>) => !!c.conectadoEn && (c.coexistencia === 'si' || c.coexistencia === 'desconocida');

export interface AvisoDeCuenta { wabaId: string; motivo: string; ocurridoMs: number }

/**
 * `account_update` que deja el número sin conexión. Meta no dice el número, solo la cuenta: en `PARTNER_REMOVED` va en
 * `waba_info`; en `ACCOUNT_OFFBOARDED`, en el id de la entrada. `ACCOUNT_RECONNECTED` no reactiva nada: se vuelve a conectar.
 */
export function leerAvisoDeCuenta(
  entry: { id?: string; time?: number | string },
  value: { event?: string; waba_info?: { waba_id?: string }; disconnection_info?: { reason?: string } },
): AvisoDeCuenta | null {
  const wabaId = value.event === 'PARTNER_REMOVED' ? value.waba_info?.waba_id : value.event === 'ACCOUNT_OFFBOARDED' ? entry.id : null;
  const segundos = Number(entry.time);
  if (!wabaId || !/^\d+$/.test(wabaId) || !Number.isFinite(segundos) || segundos <= 0) return null;
  const motivo = value.disconnection_info?.reason ?? value.event ?? '';
  return { wabaId, motivo: /^[A-Z_]{1,60}$/.test(motivo) ? motivo : 'DESCONOCIDO', ocurridoMs: segundos * 1000 };
}

/** ¿Este aviso afecta a esta conexión? Uno anterior a la última conexión es una repetición vieja. */
export function afectaAConexion(c: Record<string, string>, a: AvisoDeCuenta): boolean {
  // `time` de Meta viene en segundos: el margen evita descartar un aviso del mismo segundo que la conexión.
  return conectadoEnCoexistencia(c) && c.wabaId === a.wabaId && !c.desconectadoMeta && a.ocurridoMs + 1000 > Number(c.conectadoEn);
}

const MOTIVOS: Record<string, string> = {
  PRIMARY_INACTIVITY: 'el móvil principal estuvo demasiado tiempo sin usarse',
  COMPANION_INACTIVITY: 'un dispositivo vinculado estuvo demasiado tiempo sin usarse',
  CHANGE_NUMBER: 'se cambió el número en el móvil',
  BUSINESS_DOWNGRADE: 'el móvil pasó de WhatsApp Business a WhatsApp normal',
  ACCOUNT_DISCONNECTED: 'se desconectó desde la app del móvil',
  USER_RE_REGISTERED: 'el número se volvió a registrar en un móvil',
};

export interface EstadoConexion { etiqueta: string; texto: string }

/** Lo que impide que la conexión esté bien, para la fila y el cajón. `null` = nada que contar. */
export function estadoCoexistencia(c: Record<string, string>): EstadoConexion | null {
  if (c.desconectadoMeta) {
    return {
      etiqueta: 'Desconectado',
      texto: `WhatsApp se desconectó${MOTIVOS[c.desconectadoMeta] ? ` porque ${MOTIVOS[c.desconectadoMeta]}` : ' en Meta'}. No salen mensajes: vuelve a conectarlo. Tu móvil sigue funcionando.`,
    };
  }
  if (!conectadoEnCoexistencia(c) || SINCRONIZACIONES.every(([, clave]) => c[clave]?.startsWith('pedida:'))) return null;
  const limite = new Date(Number(c.conectadoEn) + PLAZO_SINCRONIZACION_MS)
    .toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  return {
    etiqueta: 'Sin terminar',
    texto: `Falta sincronizar con tu móvil. Meta da de plazo hasta el ${limite}; después hay que desconectarlo desde el móvil y conectarlo otra vez.`,
  };
}
