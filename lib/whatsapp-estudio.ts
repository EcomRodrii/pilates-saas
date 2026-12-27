// ¿Con qué credenciales de WhatsApp cuenta ESTE estudio, y qué plantillas tiene
// ya aprobadas en Meta?
//
// La regla vivía copiada en cada llamador (`config.token && config.phoneId`,
// `config.plantillaX === 'true'`), y con siete emisores compartiéndola eso es
// siete sitios donde equivocarse de nombre de clave y no enterarse: un typo en
// `plantillaHuecoAprobada` no rompe nada visible, solo hace que el estudio que
// SÍ la tiene aprobada siga mandando texto suelto que Meta no entrega fuera de
// la ventana de 24 h.
//
// PURO a propósito, sin tocar la base de datos: `lib/db/supabase-data-admin.ts`
// importa `server-only`, que revienta bajo `node --test`. El llamador trae la
// fila (con `dbGetIntegracionConfig`, o del `select` en lote del cron de
// recordatorios) y esto solo la interpreta — así la interpretación se puede
// probar sin montar medio servidor.

import { leerTope } from './whatsapp-chat/contador.ts';
import type { WhatsAppCredenciales } from './whatsapp.ts';
import { conectadoEnCoexistencia, esAltaConMeta } from './whatsapp-coexistencia.ts';
import { definicion, type TipoPlantilla } from './whatsapp-plantillas.ts';

/** La fila de `integraciones` tal cual, en lo que a esto le importa. */
export interface FilaIntegracionWhatsApp {
  activo: boolean;
  config: Record<string, string> | null | undefined;
}

export interface WhatsAppDelEstudio extends WhatsAppCredenciales {
  /** `recordatorio_clase` (UTILITY) — cron de recordatorios de clase. */
  plantillaRecordatorio: boolean;
  /** `hueco_disponible` (MARKETING) — «Rellenar hueco» de la agenda de la home. */
  plantillaHueco: boolean;
  /** `sustitucion_urgente` (UTILITY) — aviso a la instructora candidata. */
  plantillaSustitucion: boolean;
  /** El número aún no está activado en Meta: los recordatorios esperan. */
  registroPendiente?: boolean;
  /** Alta hecha conectando con Meta: lo atrasado puede esperar a la mañana. */
  altaMeta?: boolean;
  /** El estudio sigue contestando desde su móvil: sin el menú de reservas (que sabe callar), el bot no contesta. */
  enElMovil?: boolean;
  /** Meta ya contestó que no hay permiso: no se le vuelve a preguntar hasta reconectar o probar con éxito. */
  sinPermiso?: boolean;
  /** Ver `leerSilencio`. */
  silencio?: HorarioSilencio | null;
  /** Qué plantilla se manda para cada aviso (la aprobada en uso; cambia si el estudio cambió el texto). */
  plantilla: (tipo: TipoPlantilla) => { nombre: string; idioma: string; verificar?: { wabaId: string; categoria: string } };
  /**
   * El chat contesta en este número (lib/whatsapp-chat); reservar y cancelar, solo con el menú. Apagado de serie: el número del
   * estudio puede ser también donde le escribe la gente para otras cosas, y contestarles con un menú sin que el estudio lo
   * haya querido sería peor que no contestar.
   */
  chatReservas: boolean;
  /** Con qué saluda el chat a quien no tiene ficha. `null` = el saludo de serie. */
  saludoNuevas: string | null;
  /**
   * Menú de reservas por WhatsApp (reservar, plaza fija, horarios y tarifas, hablar con el estudio, pago por enlace). Apagado
   * de serie, y además exige `chatReservas` y que la plataforma autorice al estudio (`WHATSAPP_RESERVAS_ACTIVO`).
   */
  reservasMenu: boolean;
  /** Tope de mensajes de servicio entregados al mes desde este número; al llegar, contesta una persona. */
  topeServicio: number;
}

/** Horas (de Madrid) en las que no se mandan recordatorios atrasados por WhatsApp. `desde` > `hasta` cruza la medianoche. */
export interface HorarioSilencio { desde: number; hasta: number }
export const SILENCIO_POR_DEFECTO: HorarioSilencio = { desde: 22, hasta: 8 };

/** Lo elegido en el cajón: `null` = sin horario de silencio; `undefined` = nada elegido (o ilegible), vale el de serie. */
function leerSilencio(c: Record<string, string>): HorarioSilencio | null | undefined {
  if (c.silencio === 'no') return null;
  const [desde, hasta] = [c.silencioDesde, c.silencioHasta].map((v) => (/^([01]?\d|2[0-3])$/.test(v ?? '') ? Number(v) : NaN));
  return Number.isNaN(desde) || Number.isNaN(hasta) ? undefined : { desde, hasta };
}

/**
 * `null` = este estudio no puede mandar WhatsApp ahora mismo (no conectó la
 * integración, la apagó, o la fila está a medias). Nunca credenciales a medias:
 * sin las DOS claves no hay envío posible, y devolver un `phoneId` sin token
 * solo serviría para que el llamador se llevara un 401 de Meta más adelante.
 *
 * Cada interruptor de plantilla es INDEPENDIENTE: dar por aprobada una que no
 * lo está devuelve 132001 en TODOS los envíos de ese emisor, no en algunos.
 */
export function whatsappDelEstudio(fila: FilaIntegracionWhatsApp | null | undefined): WhatsAppDelEstudio | null {
  if (!fila?.activo) return null;
  const config = fila.config ?? {};
  const token = config.token;
  const phoneId = config.phoneId;
  // Meta avisó de que se desconectó: ni se envía ni se contesta.
  if (!token || !phoneId || config.desconectadoMeta) return null;
  return {
    token,
    phoneId,
    // La casilla se guarda como el STRING 'true' (viene de un checkbox del
    // formulario de Integraciones, no de un boolean de Postgres) — comparar
    // con `!!config.plantillaAprobada` daría true también para 'false'.
    plantillaRecordatorio: config.plantillaAprobada === 'true',
    plantillaHueco: config.plantillaHuecoAprobada === 'true',
    plantillaSustitucion: config.plantillaSustitucionAprobada === 'true',
    ...(config.registroPendiente ? { registroPendiente: true } : {}),
    ...(esAltaConMeta(config) ? { altaMeta: true } : {}),
    ...(esAltaConMeta(config) && config.permisoRetirado ? { sinPermiso: true } : {}),
    ...(leerSilencio(config) !== undefined ? { silencio: leerSilencio(config) } : {}),
    ...(conectadoEnCoexistencia(config) ? { enElMovil: true } : {}),
    plantilla: (tipo) => ({
      nombre: config[definicion(tipo).claveNombre] || definicion(tipo).nombreBase,
      idioma: 'es',
      // Antes de enviar se confirma con Meta estado y categoría (solo lee). Sin cuenta (`wabaId`) no se puede preguntar.
      ...(config.wabaId
        ? { verificar: { wabaId: config.wabaId, categoria: definicion(tipo).categoria } } : {}),
    }),
    chatReservas: config.chatReservas === 'true',
    saludoNuevas: config.saludoNuevas?.trim() || null,
    reservasMenu: config.chatReservas === 'true' && config.reservasMenu === 'true',
    topeServicio: leerTope(config.topeServicio),
  };
}
