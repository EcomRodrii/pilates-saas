// Lo que los pasos del Decision OS (lib/inngest/decision.ts) pueden DEVOLVER.
//
// Inngest (EE. UU.) guarda todo lo que devuelve cada `step.run` —y sus errores—.
// Por eso un paso solo devuelve ids (uuid), enums, contadores, booleanos y fechas
// ISO: los datos de las clientas (nombre, email, teléfono, títulos y motivos de
// las recomendaciones, fichas, recibos, snapshot…) se leen y se usan DENTRO del
// paso, y de él sale únicamente lo que el resto de la función necesita para
// decidir qué hacer a continuación. Puro (sin red ni imports de servidor):
// corre con `node --test`.
import type { AccionDecision, EstadoRecomendacion, Recomendacion, TipoRecomendacion } from '../decision/tipos.ts';
import type { IntentoCobro } from '../decision/resultado-ejecucion.ts';
import { porQueNoLeLlega } from '../decision/efecto-aprobar.ts';
import { TEXTO_MOTIVO, type MotivoNoEnviada } from '../crecimiento/llenar-clases.ts';
import { limpiarTexto } from '../sentry-scrub.ts';

// ── Análisis ─────────────────────────────────────────────────────────────────

/** Todo lo que el análisis (`analizar-y-persistir`) deja a los pasos siguientes: contadores y el id del resumen. */
export interface ContadoresAnalisis {
  recomendaciones: number;
  prioridades: number;
  candidatasGeneradas: number;
  candidatasDescartadas: number;
  recomendacionesPersistidas: number;
  socios: number;
  sesiones: number;
  recibosPendientes: number;
  /** Id de la fila de `resumen_diario` (el texto y el saludo ya están en la base de datos). */
  resumenDiarioId: string;
}

// ── Ejecución de una recomendación aprobada ─────────────────────────────────

/** De la recomendación, solo lo que decide por qué rama sigue el ejecutor: ids y enums. */
export interface ControlEjecucion {
  estado: EstadoRecomendacion;
  studioId: string;
  tipo: TipoRecomendacion;
  accionTipo: AccionDecision['tipo'];
  /** Solo en un cobro (`COBRAR_RECIBOS`): los ids de los recibos que señaló el análisis. */
  reciboIds: string[];
  socioId: string | null;
  resueltoPor: string | null;
}

export function controlEjecucionDe(r: Recomendacion): ControlEjecucion {
  return {
    estado: r.estado, studioId: r.studioId, tipo: r.tipo, accionTipo: r.accion.tipo,
    reciboIds: r.accion.tipo === 'COBRAR_RECIBOS' ? [...r.accion.reciboIds] : [],
    socioId: r.socioId, resueltoPor: r.resueltoPor,
  };
}

/** De una recomendación ya EJECUTADA, lo que hace falta para esperar y medir: el tipo y cuándo se resolvió. */
export interface ControlMedicion {
  tipo: TipoRecomendacion;
  resueltoEn: string;
}

/** `null` si no está EJECUTADA o no tiene fecha de resolución: no hay nada que medir. */
export function controlMedicionDe(r: Recomendacion): ControlMedicion | null {
  if (r.estado !== 'EJECUTADA' || !r.resueltoEn) return null;
  return { tipo: r.tipo, resueltoEn: r.resueltoEn };
}

/** Lo que dice el cierre (`dbTransicionarRecomendacion`) sin su `motivo`, que es el mensaje de la base de datos. */
export function cierreSeguro(t: { ok: boolean; noEstaba?: boolean }): { ok: boolean; noEstaba: boolean } {
  return { ok: t.ok, noEstaba: t.noEstaba === true };
}

/**
 * Un intento de cobro tal como sale del paso `cobrar-*`: solo los campos que lee
 * `resumirCobro`. El `error` es una frase del catálogo de cobros (lib/billing/
 * stripe-cobros.ts), sin datos de la clienta; pasa por `limpiarTexto` por si acaso.
 */
export function intentoDeCobro(r: {
  ok: boolean; status?: string; errorCode?: string; error?: string; importe?: number; aviso?: 'COBRADO_SIN_PERSISTIR';
}): IntentoCobro {
  return {
    ok: r.ok,
    ...(r.status !== undefined ? { status: r.status } : {}),
    ...(r.errorCode !== undefined ? { errorCode: r.errorCode } : {}),
    ...(r.error !== undefined ? { error: limpiarTexto(r.error) } : {}),
    ...(r.importe !== undefined ? { importe: r.importe } : {}),
    ...(r.aviso !== undefined ? { aviso: r.aviso } : {}),
  };
}

// ── Envío de un mensaje a la clienta (email / WhatsApp) ─────────────────────

export type CodigoEnvio =
  | 'EMAIL_ENVIADO' | 'EMAIL_SIN_CLIENTE' | 'EMAIL_SIN_FICHA' | 'EMAIL_SIN_DIRECCION' | 'EMAIL_SIN_MENSAJE'
  | 'EMAIL_NO_CONFIGURADO' | 'EMAIL_RECHAZADO' | 'EMAIL_INCIERTO'
  | 'NO_LLEGA' | 'INVITACION_NO_SALE' | 'OPOSICION' | 'OPOSICION_SIN_COMPROBAR'
  | 'CONTACTO_SIN_CLIENTE' | 'CONTACTO_SIN_MENSAJE' | 'CONTACTO_SIN_FICHA'
  | 'CONTACTO_DEUDA_SIN_COMPROBAR' | 'CONTACTO_DEUDA_SALDADA'
  | 'CONTACTO_WHATSAPP_ENVIADO' | 'CONTACTO_WHATSAPP_RECHAZADO' | 'CONTACTO_WHATSAPP_INCIERTO' | 'CONTACTO_EMAIL_ENVIADO';

/** Los booleanos de los que depende `porQueNoLeLlega`: con ellos se escribe la frase fuera del paso. */
export interface NoLlega {
  sinPermisoOfertas: boolean;
  tieneEmail: boolean;
  porWhatsapp: boolean;
  correoRoto: boolean;
}

/** Lo que devuelven `enviar-email-codigo` y `contactar-socia-codigo`: un código, sin una sola palabra de texto libre. */
export interface ResultadoEnvio {
  ok: boolean;
  codigo: CodigoEnvio;
  /** `EMAIL_ENVIADO`: el mensaje llevaba un código de descuento (se reconstruye con el id de la recomendación). */
  conCodigoDescuento?: boolean;
  /** `NO_LLEGA`: por qué no hay por dónde escribirle. */
  noLlega?: NoLlega;
  /** `INVITACION_NO_SALE`: lo que se encontró al volver a comprobarlo todo justo antes del correo. */
  motivoInvitacion?: MotivoNoEnviada;
  /** Un mensaje que no sale en un REINTENTO del paso: el intento anterior pudo mandarlo y perderse la respuesta. */
  trasReintento?: true;
}

/**
 * Un mensaje que no sale en un REINTENTO del paso no se da por «no enviado»: un
 * intento anterior pudo mandarlo y perderse la respuesta (y si entretanto ella
 * reservó, pagó o retiró su permiso, la comprobación ya dice que no). Queda como
 * incierto y cuenta como mensaje. También un WhatsApp rechazado: lo suyo está
 * anotado (reserva-contacto.ts), pero no si el intento anterior salió por email.
 */
export function conReintento(e: ResultadoEnvio, intento: number): ResultadoEnvio {
  return !e.ok && e.codigo !== 'CONTACTO_WHATSAPP_INCIERTO' && intento > 0 ? { ...e, trasReintento: true } : e;
}

/**
 * ¿Pudo salir el correo aunque el SDK de Resend devuelva `error`? No lanza nunca: una
 * respuesta perdida llega con `statusCode` null y un 5xx con el suyo. El 409 es de la
 * clave de idempotencia: ya la usó un envío anterior de esta misma recomendación.
 * Cualquier otro código (validación, cuota, 429) es un «no» de verdad.
 */
export function correoPudoSalir(error: { statusCode?: number | null }): boolean {
  const s = error.statusCode;
  return typeof s !== 'number' || s >= 500 || s === 409;
}

/** Quedó sin saberse si salió: se cierra con `incierto` y cuenta como mensaje (Autopilot no le vuelve a escribir). */
export function envioIncierto(e: ResultadoEnvio): boolean {
  return e.trasReintento === true || e.codigo === 'EMAIL_INCIERTO' || e.codigo === 'CONTACTO_WHATSAPP_INCIERTO';
}

/**
 * El aviso al ejecutor de una invitación (Llenar clases). Con id estable: un doble
 * clic o el barrido no arrancan una segunda ejecución mientras Inngest lo recuerda.
 */
export function eventoInvitacion(recomendacionId: string) {
  return {
    id: `invitar-clase-${recomendacionId}`, name: 'decision/recommendation.approved',
    data: { recomendacionId, efecto: 'ENVIAR_EMAIL' },
  };
}

/**
 * La frase que queda en Actividad y en `recomendaciones.resultado`. Se escribe
 * FUERA del paso a partir del código. `codigoDescuento` es el de la recomendación
 * (determinista por su id): el propietario tiene que poder ver qué se prometió.
 */
export function detalleDeEnvio(r: ResultadoEnvio, codigoDescuento: string | null): string {
  if (r.trasReintento) return 'No se sabe si el mensaje llegó a salir en el primer intento, y no se ha vuelto a enviar para no duplicarlo.';
  switch (r.codigo) {
    case 'EMAIL_ENVIADO': return r.conCodigoDescuento && codigoDescuento ? `Email enviado · código ${codigoDescuento}` : 'Email enviado';
    case 'EMAIL_SIN_CLIENTE': return 'Sin cliente asociado';
    case 'EMAIL_SIN_FICHA': return 'No se ha encontrado su ficha: no se le ha enviado nada';
    case 'EMAIL_SIN_DIRECCION': return 'El cliente no tiene email registrado';
    case 'EMAIL_SIN_MENSAJE': return 'Sin mensaje para el cliente para este tipo de recomendación';
    case 'EMAIL_NO_CONFIGURADO': return 'Resend no configurado (RESEND_API_KEY)';
    case 'EMAIL_RECHAZADO': return 'El proveedor de correo no ha aceptado el mensaje: no se le ha enviado nada.';
    case 'EMAIL_INCIERTO': return 'El proveedor de correo no ha confirmado el envío: no se sabe si le ha llegado, y no se ha vuelto a enviar para no duplicarlo.';
    case 'NO_LLEGA': {
      const n = r.noLlega ?? { sinPermisoOfertas: false, tieneEmail: true, porWhatsapp: false, correoRoto: false };
      return `No se le ha enviado nada: ${porQueNoLeLlega(
        { whatsapp: false, email: false, sinPermisoOfertas: n.sinPermisoOfertas },
        { tieneEmail: n.tieneEmail, porWhatsapp: n.porWhatsapp, correoRoto: n.correoRoto },
      )}.`;
    }
    case 'INVITACION_NO_SALE':
      return `No se le ha enviado la invitación${r.motivoInvitacion ? `. ${TEXTO_MOTIVO[r.motivoInvitacion]}` : ''}.`;
    case 'OPOSICION': return 'Ha pedido que sus datos no se usen para recomendaciones: no se le ha enviado nada. Puedes escribirle tú.';
    case 'OPOSICION_SIN_COMPROBAR': return 'No se ha podido comprobar si acepta recomendaciones: no se le ha enviado nada. Inténtalo más tarde.';
    case 'CONTACTO_SIN_CLIENTE': return 'Recomendación sin cliente: marcada como gestionada.';
    case 'CONTACTO_SIN_MENSAJE': return 'Sin mensaje automático para este tipo: marcada como gestionada.';
    case 'CONTACTO_SIN_FICHA': return 'No se ha encontrado su ficha: no se le ha enviado nada.';
    case 'CONTACTO_DEUDA_SIN_COMPROBAR': return 'No se ha podido comprobar si sigue debiendo: no se le ha enviado nada.';
    case 'CONTACTO_DEUDA_SALDADA': return 'Ya no tiene pagos pendientes: no se le ha enviado nada.';
    case 'CONTACTO_WHATSAPP_ENVIADO': return 'WhatsApp enviado';
    case 'CONTACTO_WHATSAPP_RECHAZADO': return 'No se le ha enviado nada: WhatsApp no ha aceptado el mensaje y no hay email por el que mandárselo.';
    case 'CONTACTO_WHATSAPP_INCIERTO': return 'No se sabe si el WhatsApp ha llegado y no se ha vuelto a enviar para no duplicarlo. Compruébalo en tu WhatsApp Business antes de contactarla de nuevo.';
    case 'CONTACTO_EMAIL_ENVIADO': return 'Mensaje enviado por email';
  }
}

// ── Errores que llegan a Inngest ─────────────────────────────────────────────

/**
 * El mensaje de un paso que falla: fijo, con el nombre del paso y ids. El error
 * de verdad (que puede llevar texto de la base de datos o de un proveedor) va a
 * Sentry, que lo limpia; el que se lanza hacia Inngest no lo lleva.
 */
export function mensajeDePasoFallido(paso: string, ids: Readonly<Record<string, string>>): string {
  const detalle = Object.entries(ids).map(([k, v]) => `${k}=${v}`).join(' ');
  return `[decision] el paso ${paso} ha fallado${detalle ? ` (${detalle})` : ''}: el detalle está en Sentry`;
}
