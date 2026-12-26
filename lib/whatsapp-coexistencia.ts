// Coexistencia (el estudio conserva la app WhatsApp Business en su móvil). PURO: sin base de datos ni red.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
import { reservasWhatsappAutorizadas } from './whatsapp-chat/interruptor.ts';
import { textoPendiente } from './whatsapp-registro.ts';
import type { SaludIntegracion } from './integraciones/salud.ts';
import type { EstadoNumero } from './whatsapp.ts';

/** Meta retiró el acceso (token caducado o revocado, error 190). Se guarda como salud y se reconoce por este texto. */
export const MENSAJE_SIN_PERMISO = 'Meta ya no autoriza esta conexión. Vuelve a conectar WhatsApp.';

export const MENSAJE_SIN_CONEXION = 'Meta no da este número por conectado: los mensajes pueden no salir. Vuelve a conectar WhatsApp.';
export const MENSAJE_FUERA_DEL_MOVIL = 'Tu número ya no está en la app WhatsApp Business de tu móvil. Vuelve a conectar WhatsApp.';

/** Meta da 24 h para pedir contactos e historial; pasado el plazo hay que dar de baja y repetir el alta. */
export const PLAZO_SINCRONIZACION_MS = 24 * 3_600_000;

/** Las dos peticiones y dónde se anota cada una. */
export const SINCRONIZACIONES = [['smb_app_state_sync', 'sincContactos'], ['history', 'sincHistorial']] as const;

/** Pedir la sincronización hace que los contactos pasen por el servidor: apagado de serie, mismo formato que los demás. */
export const sincronizacionAutorizada = (studioId: string) => reservasWhatsappAutorizadas(process.env.WHATSAPP_COEX_SYNC, studioId);

/** Solo las altas hechas con esta versión (`conectadoEn`) y en las que el móvil puede seguir usándose. */
/** Alta hecha con el botón de Meta: deja cuenta (`wabaId`) y, desde #3389, fecha. Un único criterio para probar, silencio y pantalla. */
export const esAltaConMeta = (c: Record<string, string>) => !!(c.wabaId || c.conectadoEn);
export const conectadoEnCoexistencia = (c: Record<string, string>) => !!c.conectadoEn && (c.coexistencia === 'si' || c.coexistencia === 'desconocida');

export interface AvisoDeCuenta { evento: 'PARTNER_REMOVED' | 'ACCOUNT_OFFBOARDED'; wabaId: string; motivo: string; ocurridoMs: number }

/**
 * `account_update` que deja el número sin conexión. Meta no dice el número, solo la cuenta: en `PARTNER_REMOVED` va en
 * `waba_info`; en `ACCOUNT_OFFBOARDED`, en el id de la entrada. `ACCOUNT_RECONNECTED` no reactiva nada: se vuelve a conectar.
 */
export function leerAvisoDeCuenta(
  entry: { id?: string; time?: number | string },
  value: { event?: string; waba_info?: { waba_id?: string }; disconnection_info?: { reason?: string } },
): AvisoDeCuenta | null {
  const evento = value.event === 'PARTNER_REMOVED' || value.event === 'ACCOUNT_OFFBOARDED' ? value.event : null;
  if (!evento) return null;
  const wabaId = evento === 'PARTNER_REMOVED' ? value.waba_info?.waba_id : entry.id;
  const segundos = Number(entry.time);
  if (!wabaId || !/^\d+$/.test(wabaId) || !Number.isFinite(segundos) || segundos <= 0) return null;
  const motivo = value.disconnection_info?.reason ?? value.event ?? '';
  return { evento, wabaId, motivo: /^[A-Z_]{1,60}$/.test(motivo) ? motivo : 'DESCONOCIDO', ocurridoMs: segundos * 1000 };
}

/** ¿Este aviso afecta a esta conexión? Uno anterior a la última conexión es una repetición vieja. */
export function afectaAConexion(c: Record<string, string>, a: AvisoDeCuenta): boolean {
  // `time` de Meta viene en segundos: el margen evita descartar un aviso del mismo segundo que la conexión.
  // Meta no dice el número, solo la cuenta: caen todas las sedes de esa cuenta. `PARTNER_REMOVED` retira el acceso a
  // cualquier alta por Meta; `ACCOUNT_OFFBOARDED` solo está documentado para coexistencia.
  const alcanzada = a.evento === 'PARTNER_REMOVED' ? !!c.conectadoEn : conectadoEnCoexistencia(c);
  return alcanzada && c.wabaId === a.wabaId && !c.desconectadoMeta && a.ocurridoMs + 1000 > Number(c.conectadoEn);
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
export function estadoCoexistencia(c: Record<string, string>, ahoraMs = Date.now()): EstadoConexion | null {
  if (c.desconectadoMeta) {
    return {
      etiqueta: 'Desconectado',
      texto: `WhatsApp se desconectó${MOTIVOS[c.desconectadoMeta] ? ` porque ${MOTIVOS[c.desconectadoMeta]}` : ' en Meta'}. No salen mensajes: vuelve a conectarlo.${conectadoEnCoexistencia(c) ? ' Tu móvil sigue funcionando.' : ''}`,
    };
  }
  if (!conectadoEnCoexistencia(c) || SINCRONIZACIONES.every(([, clave]) => c[clave]?.startsWith('pedida:'))) return null;
  const plazo = Number(c.conectadoEn) + PLAZO_SINCRONIZACION_MS;
  if (ahoraMs >= plazo) {
    return { etiqueta: 'Sin terminar', texto: 'No se sincronizó con tu móvil dentro de las 24 horas. Desconecta Tentare desde el móvil y conéctalo otra vez.' };
  }
  const limite = new Date(plazo)
    .toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  return {
    etiqueta: 'Sin terminar',
    texto: `Falta sincronizar con tu móvil. Meta da de plazo hasta el ${limite}; después hay que desconectarlo desde el móvil y conectarlo otra vez.`,
  };
}

/**
 * Lo que dice Meta del número de un alta hecha con Meta (con `wabaId`), al comprobarlo. `null` = está bien. Solo informa: no desconecta nada
 * (eso lo hace el aviso de Meta). Una caída o un límite de peticiones no son una respuesta: no se manda reconectar.
 */
export function diagnosticoDeNumero(c: Record<string, string>, n: EstadoNumero): { error: string; reconectar: boolean } | null {
  const sinSaber = { error: 'No se ha podido comprobar el número con Meta. Prueba en unos minutos.', reconectar: false };
  if (!n.ok) return n.sinPermiso || n.sinAcceso ? { error: MENSAJE_SIN_PERMISO, reconectar: true } : sinSaber;
  // Número limitado o sancionado por Meta: sigue siendo suyo y reconectar no lo arregla.
  if (n.estado && ['FLAGGED', 'RATE_LIMITED', 'RESTRICTED', 'BANNED'].includes(n.estado)) {
    return { error: 'Meta tiene limitado este número: los mensajes pueden no salir. Revísalo en WhatsApp Manager.', reconectar: false };
  }
  // Solo estos dicen que no está conectado; sin estado, `UNKNOWN` o uno que no conocemos no es una respuesta.
  if (n.estado && ['DISCONNECTED', 'DELETED', 'MIGRATED', 'PENDING', 'UNVERIFIED'].includes(n.estado)) {
    return { error: MENSAJE_SIN_CONEXION, reconectar: true };
  }
  if (n.estado !== 'CONNECTED') return sinSaber;
  return c.coexistencia === 'si' && n.enApp === false ? { error: MENSAJE_FUERA_DEL_MOVIL, reconectar: true } : null;
}

export interface ProblemaDeConexion extends EstadoConexion { reconectar: boolean }

/**
 * La ÚNICA respuesta a «¿se puede decir que está conectado?», para la fila y el cajón. Manda lo guardado en la conexión
 * (lo mismo que mira el envío), no la hora del último envío: un mensaje rezagado no la contradice.
 */
export function problemaDeConexion(c: Record<string, string>, salud: SaludIntegracion, ahoraMs = Date.now()): ProblemaDeConexion | null {
  if (c.desconectadoMeta) return { ...estadoCoexistencia(c, ahoraMs)!, reconectar: true };
  const fallo = c.wabaId && salud.estado === 'FALLANDO' ? salud.error : null;
  // `permisoRetirado` es de la conexión: un aviso de entrega rezagado que ponga la salud en verde no lo borra.
  if (c.registroBloqueado === 'permiso' || c.permisoRetirado || fallo === MENSAJE_SIN_PERMISO) return { etiqueta: 'Sin permiso', texto: MENSAJE_SIN_PERMISO, reconectar: true };
  if (fallo === MENSAJE_SIN_CONEXION || fallo === MENSAJE_FUERA_DEL_MOVIL) return { etiqueta: 'Sin conexión', texto: fallo, reconectar: true };
  const sincronizacion = estadoCoexistencia(c, ahoraMs);
  if (sincronizacion) return { ...sincronizacion, reconectar: false };
  // Con el PIN bloqueando, lo único que lo arregla es volver a conectar.
  return c.registroPendiente ? { etiqueta: 'Sin terminar', texto: textoPendiente(c), reconectar: c.registroBloqueado === 'pin' } : null;
}
