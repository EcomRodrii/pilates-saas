import { Inngest } from 'inngest';
import { encryptionMiddleware } from '@inngest/middleware-encryption';
import { SanearErroresMiddleware } from './sanear-errores.ts';

// Auditoría CTO: los dispatchers cron (fan-out por estudio) mandaban TODOS los
// eventos en una sola llamada a step.sendEvent. Con pocos estudios no se nota,
// pero a la escala que se está preparando el producto (cientos de estudios) el
// tamaño del array de eventos crecería sin límite en una única invocación —
// Inngest recomienda no mandar lotes sin acotar. Trocear en lotes fijos
// mantiene el comportamiento actual (mismos eventos, mismo destino) y escala
// sin tocar nada más el día que haya 500 estudios en vez de 11.
const TAMANO_LOTE_FAN_OUT = 500;

export async function enviarFanOutEnLotes<T>(
  step: { sendEvent: (id: string, events: { name: string; data: Record<string, unknown> }[]) => Promise<unknown> },
  idBase: string,
  name: string,
  items: T[],
  aEvento: (item: T) => Record<string, unknown>,
  // `items` suele salir de un step memorizado: lo que no deba salir hoy se quita aquí, DESPUÉS de cortar en lotes, para
  // que un replay no mueva a nadie a un lote que ya se envió.
  sigue: (item: T) => boolean = () => true,
): Promise<void> {
  for (let i = 0; i < items.length; i += TAMANO_LOTE_FAN_OUT) {
    const lote = items.slice(i, i + TAMANO_LOTE_FAN_OUT).filter(sigue);
    if (!lote.length) continue;
    await step.sendEvent(`${idBase}-${i / TAMANO_LOTE_FAN_OUT}`, lote.map(item => ({ name, data: aEvento(item) })));
  }
}

// Cliente Inngest — la cola de trabajos en segundo plano (P0-4/36). Las keys
// (INNGEST_EVENT_KEY para enviar eventos, INNGEST_SIGNING_KEY para autenticar
// las llamadas que Inngest hace a /api/inngest) se leen solas de esas env vars;
// en local/dev, sin ellas, arranca en modo dev contra el Dev Server de Inngest.
//
// Se importa ANTES que nada en el route de serve (ver la nota de OTel del SDK).
//
// Cifrado de extremo a extremo (RGPD): los pasos (`step.run`) devuelven filas de
// clientas y Inngest las guarda como estado de la ejecución. Con
// INNGEST_ENCRYPTION_KEY definida, el resultado de cada paso y la salida de la
// función se cifran en nuestro servidor antes de salir hacia Inngest (que solo
// guarda texto cifrado) y se descifran al volver. Sin clave, el middleware no
// se registra y todo sigue como antes: se activa poniendo la variable en Vercel.
// Los datos en curso sin cifrar se leen igual (el middleware deja pasar lo que
// no lleva marcador). Rotación: INNGEST_ENCRYPTION_KEY_ANTERIOR como respaldo
// de descifrado hasta que terminen las ejecuciones antiguas.
export function middlewareCifradoInngest(env: NodeJS.ProcessEnv = process.env) {
  const key = env.INNGEST_ENCRYPTION_KEY?.trim();
  if (!key) return [];
  const anterior = env.INNGEST_ENCRYPTION_KEY_ANTERIOR?.trim();
  return [
    encryptionMiddleware({
      key,
      ...(anterior ? { fallbackDecryptionKeys: [anterior] } : {}),
    }),
  ];
}

// El saneado va siempre, con o sin clave: el cifrado no cubre los errores.
export const inngest = new Inngest({
  id: 'pilates-saas',
  middleware: [SanearErroresMiddleware, ...middlewareCifradoInngest()],
});

// Nombres de eventos, centralizados para no escribir strings sueltos.
export const EVENTS = {
  AUTOMATIZACIONES_ESTUDIO: 'automatizaciones/studio.process',
  // Dunning (0041) — barrido diario de reintentos de cobro, un evento por estudio.
  DUNNING_ESTUDIO: 'dunning/studio.sweep',
  // Renovaciones de planes mensuales — genera en servidor el recibo de
  // renovación de las cuotas caducadas (antes lo hacía el navegador al abrir
  // el panel, sin proximo_reintento → nunca entraba al dunning).
  RENOVACIONES_ESTUDIO: 'renovaciones/studio.sweep',
  // Decision OS (DECISION-OS-ARQUITECTURA.md §6) — additivo, no toca los de arriba.
  DECISION_ANALYZE: 'decision/studio.analyze',
  DECISION_APPROVED: 'decision/recommendation.approved',
  DECISION_MEASURE: 'decision/outcome.measure',
  // Sustituciones — motor de escalado. Se emite cada vez que se contacta a una
  // candidata; la función de escalado espera, recuerda, sube de canal y (en modo
  // autónomo) avanza al siguiente del ranking o alerta a la propietaria.
  SUSTITUCION_CONTACTADA: 'sustitucion/contactada',
  // Valoraciones (0044) — barrido que, tras cada clase, pide valoración a las
  // alumnas apuntadas. Un evento por estudio (fan-out del dispatcher cron).
  VALORACIONES_ESTUDIO: 'valoraciones/studio.sweep',
  // Confirmación por riesgo de plantón (0059) — dos barridos, un evento por
  // estudio cada uno: pedir confirmación (víspera) y liberar si no responde
  // a tiempo (corte).
  CONFIRMACION_RIESGO_ASK_ESTUDIO: 'confirmacion-riesgo/studio.ask',
  // CONFIRMACION_RIESGO_CORTE_ESTUDIO eliminado (2026-08-11): el corte dejó de
  // hacer fan-out por estudio — era `*/30` × nº de estudios, ~31.000 pasos/mes
  // y más del 60 % del plan free de Inngest. Ahora es una query global en el
  // propio cron, mismo arreglo que ya se aplicó a los recordatorios `*/15`.
  // Aquí vivían NOTIFICATION_EMIT y NOTIFICATION_DELIVER. El Notification
  // Engine YA NO pasa por la cola: `publish()` escribe la in-app de forma
  // síncrona y entrega los canales externos con un salto HTTP a
  // /api/notifications/deliver (ver lib/notifications/engine.ts). Fue una
  // decisión deliberada — "una cola invisible que falla en silencio nos dejó
  // sin ninguna notificación en producción"— pero el worker se quedó vivo y
  // registrado sin que nadie publicara sus eventos: quien abría el código veía
  // primero la ruta de Inngest, con reintentos y concurrencia, y creía que era
  // la que corre.
  // Auditoría 2026-09-16 (AUT-6): aquí vivían NOTIF_AUTOMACION_ESTUDIO,
  // BACKUPS_ESTUDIO, REVISIONES_SALUD_ESTUDIO y RESUMEN_SEMANAL_ESTUDIO.
  // Ninguno se emitía ni se consumía ya: los cuatro barridos corren por
  // pg_cron (`notif-*`, `backups-diarios`, `revisiones-salud`,
  // `resumen-semanal`), mismo motivo por el que ya se borraron de aquí
  // RECORDATORIOS_ESTUDIO y CONFIRMACION_RIESGO_CORTE_ESTUDIO. Comprobado sin
  // referencias en HEAD y en origin/main antes de retirarlos.
  // RECORDATORIOS_ESTUDIO eliminado (2026-09): el recordatorio de clase lo manda
  // solo el barrido de pg_cron `notif-recordatorios`. El fan-out diario de
  // Inngest por estudio mandaba lo mismo y costaba una ejecución por estudio al día.
  // Envío de campaña de marketing (docs/marketing-integrations-arquitectura.md
  // §5) — NO es fan-out de dispatcher: lo dispara un endpoint (POST
  // /api/marketing/campanas/[id]/enviar) al pulsar "Enviar", un evento por
  // campaña. Reemplaza el mapLimit(8) que orquestaba el envío en el navegador.
  CAMPANA_ENVIAR: 'campanas/campana.enviar',
  // Outreach en frío de Tentare-empresa a estudios que aún no son clientes
  // (/interno/crecimiento). Como CAMPANA_ENVIAR, lo dispara una persona al
  // pulsar "Enviar lote", no un dispatcher cron. Un evento por lote de ~10:
  // el tamaño es de reputación de dominio, no de rendimiento — ver
  // TAMANO_LOTE en lib/interno/prospeccion.ts.
  PROSPECCION_ENVIAR_LOTE: 'prospeccion/lote.enviar',
} as const;
