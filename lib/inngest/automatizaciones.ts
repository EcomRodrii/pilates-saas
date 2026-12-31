import { minimizarSocios } from '@/lib/socios/minimizar-socio';
import { encolarTardios, retirado } from '@/lib/cola/producir';
import { inngest, EVENTS, enviarFanOutEnLotes } from './client';
import { Resend } from 'resend';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { dbUpsertAutomationLog, fetchAllStudioDataServidor, dbUpdateAutomationRuleServidor, dbUpdateAutomatizacionServidor, dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { computeAutomationCandidatos, type AutomationCandidato } from '@/lib/engines/automation-engine';
import { reglaEjecutable, reglasOpcionalesEncendidas } from '@/lib/engines/reglas-opcionales';
import { computeAutomatizacionMktCandidatos, type AutomatizacionMktCandidato } from '@/lib/engines/marketing-automation-engine';
import { correoAutomatizacion } from '@/lib/emails/estudio/mensajes';
import { marcaCorreoDesde } from '@/lib/emails/estudio/marca-correo';
import type { MarcaCorreo } from '@/lib/emails/estudio/plantilla';
import { RECOMENDACION_SYSTEM_PROMPT, buildRecomendacionUserPrompt, type RecomendacionInput } from '@/lib/ai/recomendacion-prompt';
import { MARCA_INACTIVIDAD, exigirHistorialCompleto } from '@/lib/engines/senales-inactividad';
import { resendEmailProvider } from '@/lib/marketing/providers/email-resend';
import { whatsappMetaProvider } from '@/lib/marketing/providers/whatsapp-meta';
import { whatsappDelEstudio, type WhatsAppDelEstudio } from '@/lib/whatsapp-estudio';
import { firmarBajaMarketing } from '@/lib/marketing/unsubscribe-token';
import { textoConsentimientoMarketing } from '@/lib/legal-textos';
import { appUrl, resolverMarcaEstudio } from '@/lib/emails/plantillas-server';
import { dbRedaccionIaActiva } from '@/lib/decision/db';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { sinOpuestas } from '@/lib/privacidad/oposicion';
import { esDominioReservado } from '@/lib/emails/dominios-reservados';
import { idsConEmailRoto, emailsDeIds } from './rebotes-ids';
import {
  MAX_LOTES, TAM_LOTE, hashCorto, intercalar, combinarContadores, verificarLecturaLogs, LecturaParcialLogsError, claveCandidatoClasico, claveCandidatoMkt, seleccionarLote,
  resultadoLoteVacio, anotarClasico, anotarMkt, acumularLote, type ResultadoLote,
} from './lotes-automatizaciones';
import { normalizarEmail } from '@/lib/emails/rebotes';
import { emitirRecordatorioPagoMensual } from '@/lib/notifications/emit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hayProtegidos, modoColaAutomatizaciones, vaPorCola, ticks, type Manejador, type Paso } from '@/lib/cola/cola';
import { encolarDia } from '@/lib/cola/supabase';
import { hoyEnEstudio } from '@/lib/utils';
import type { AutomationLog, ResultadoLog, TriggerRule } from '@/lib/types';
import Anthropic from '@anthropic-ai/sdk';
import * as Sentry from '@sentry/nextjs';

const anthropic = new Anthropic();

// ── Redacción con IA (movida tal cual desde el cron) ─────────────────────────
// Falla-suave: si la IA no responde o no parsea, cae a `fallback`. CONTRATO
// DE SEGURIDAD: `fallback` debe ser SIEMPRE un texto ya apto para el
// destinatario final de este `input.tipo` (REACTIVACION → apto para la
// clienta; CLASE_LLENA → apto para la propietaria, nunca sale de aquí).
// Nunca pasar la nota interna de un candidato (AutomationCandidato.notaInterna)
// como fallback de un tipo que pueda acabar en un email a una clienta — eso
// fue exactamente el bug que mandaba la nota interna tal cual a la socia.
async function redactarConIA(input: RecomendacionInput, fallback: string, conIA: boolean): Promise<string> {
  // Interruptor «Redactar con IA» del estudio (lib/decision/redaccion-ia.ts):
  // apagado, el texto de serie y ningún dato de la alumna sale hacia la IA.
  if (!conIA) return fallback;
  // Sin clave no hay llamada que hacer: el SDK no lanza al construirse (deja
  // apiKey a null) y reventaba en cada `create` con "Could not resolve
  // authentication method", indistinguible de un rate limit por culpa del
  // `catch {}` de abajo. Un fallo de configuración merece su propio aviso.
  if (!process.env.ANTHROPIC_API_KEY) {
    Sentry.captureMessage('[redactarConIA] falta ANTHROPIC_API_KEY — se usa el texto por defecto', {
      level: 'error',
      tags: { fn: 'redactarConIA', tipo: input.tipo },
    });
    return fallback;
  }
  try {
    const message = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 400,
      system: RECOMENDACION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildRecomendacionUserPrompt(input) }],
    });
    const raw = message.content[0].type === 'text' ? message.content[0].text : '';
    const parsed = JSON.parse(raw);
    return parsed.mensaje || fallback;
  } catch (e) {
    // Antes era un `catch {}` que ni ligaba el error: la degradación al texto
    // genérico era invisible en Sentry y en los logs de Inngest, que reportan
    // la run como correcta porque el fallback la deja terminar bien.
    Sentry.captureException(e, { tags: { fn: 'redactarConIA', tipo: input.tipo } });
    return fallback;
  }
}

// Fallback fijo para REACTIVACION (OFRECER_DESCUENTO) cuando la IA falla o no
// responde. Debe seguir siendo válido para enviarse tal cual a la clienta —
// NUNCA la nota interna del candidato (ver contrato de redactarConIA arriba).
function fallbackReactivacion(nombre: string, descuentoPct: number, studioNombre: string): string {
  return `Hola ${nombre}, hace unos días que no te vemos por el estudio y nos encantaría que volvieras. Como agradecimiento por formar parte de ${studioNombre}, te ofrecemos un ${descuentoPct}% de descuento en tu próxima renovación. Nos encantaría verte en clase pronto: un abrazo, el equipo de ${studioNombre}.`;
}

// Fallback fijo para CROSS_SELL (PROPONER_PLAN) — mismo contrato que arriba.
function fallbackCrossSell(nombre: string, planSugerido: string, precioSugerido: number, studioNombre: string): string {
  return `Hola ${nombre}, hemos visto que sueles agotar tu bono cada mes: ¡nos encanta verte tan constante! Con tu ritmo actual, el plan ${planSugerido} (${precioSugerido}€/mes) puede salirte más a cuenta que seguir comprando bonos sueltos. ¿Te lo explicamos sin compromiso? Un abrazo, el equipo de ${studioNombre}.`;
}

// Id DETERMINISTA de log por candidato: mismo (estudio, regla, socia, recibo,
// acción, día) → mismo id. Es lo que hace idempotente el upsert cuando un
// step se reintenta, Y es el Idempotency-Key que ve Resend.
//
// Auditoría 22-sep (AU-1): antes el desempate final era el ÍNDICE del
// candidato dentro del array — que cambia entre el cron y «Ejecutar ahora»
// según el orden de iteración. Dos ejecuciones del MISMO candidato podían
// generar DOS ids distintos: el upsert por id de B sobrescribía el log
// EJECUTADO de A (se perdía su dedup y al día siguiente se reenviaba), y el
// correo de B no se enviaba — Resend devolvía ok:true con el id del correo de
// A, y el log decía «Email enviado a…» sin que hubiera salido nada. Se
// desplegó con 0 reglas activas en producción: sin logs del día con el
// formato viejo, no hay nada que este cambio pueda reenviar.
//
// La mayoría de candidatos van sobre una socia (y a veces un recibo), que sí
// identifican la instancia real. El único caso sin ninguno de los dos es
// CLASE_LLENA_RECURRENTE (un insight sin socia asociada, y puede haber varias
// franjas distintas el mismo día): se reutiliza `notaInterna` como
// discriminador — ya lleva su propia clave de franja embebida
// (`[día-hora-tipoClase]`), la misma que usa el propio motor para su dedup de
// «no repetir en 14 días» (automation-engine.ts).
function logIdCandidato(studioId: string, c: AutomationCandidato, nowISO: string): string {
  const dia = nowISO.slice(0, 10);
  const socioId = c.socio?.id ?? 'na';
  const reciboId = c.reciboId ?? 'na';
  const sinIdentidadPropia = socioId === 'na' && reciboId === 'na';
  const discriminador = sinIdentidadPropia ? `-${hashCorto(c.notaInterna ?? c.titulo)}` : '';
  return `log-${studioId}-${c.idRegla ?? c.rule.id}-${socioId}-${reciboId}-${c.accion}${discriminador}-${dia}`;
}

interface ProcesarOpts {
  studioId: string;
  studioNombre: string;
  /** Interruptor «Redactar con IA» del estudio (`dbRedaccionIaActiva`, falla cerrado). */
  conIA: boolean;
  /** Se ha leído la oposición y nadie del estudio se opuso ni limitó. Sin decirlo, se entiende que no. */
  sinOposicion?: boolean;
  /**
   * La marca del estudio para el correo, resuelta dentro del paso
   * `procesar-lote-N` (una consulta por lote, ninguna por alumna). Ver lib/emails/color-marca.ts: el color ya no sale de
   * `studios.color_primario`, que guarda un índigo de alta.
   */
  marca: MarcaCorreo;
  // ⚠️ AUT-2 (2026-09-23): `index` ya NO existe. Lo usaba solo el id de log de
  // procesarCandidatoMkt, y hacía que el mismo (automatización, socia, día)
  // generase ids distintos si cambiaba el orden del array — duplicando log y
  // correo. Los dos motores derivan ya su id de la identidad, no de la posición.
  nowISO: string;
  dry: boolean;
  resend: Resend | null;
  // Credenciales de WhatsApp del PROPIO estudio (Meta Cloud API). `null` = no
  // las tiene conectadas, que es un estado normal y no un fallo de
  // configuración de la plataforma: WhatsApp dejó de ser un secreto único de
  // Tentare cuando se retiró Twilio (ver WHATSAPP_AUDIT.md §0).
  whatsapp: WhatsAppDelEstudio | null;
  /**
   * AUT-4: direcciones (normalizadas) que `email_rebotes` tiene como rotas
   * —rebote definitivo, queja o supresión—. Solo frena el correo COMERCIAL: un
   * aviso de servicio sigue saliendo (ver lib/emails/rebotes.ts). Resend acepta
   * un envío a una dirección suprimida con 200 + id y lo descarta, así que sin
   * este corte el log decía «Email enviado a X» de un correo que nunca salió, y
   * el remitente compartido seguía escribiendo a un buzón que ya rebotó.
   */
  emailsRotos?: ReadonlySet<string>;
}

// ⚠️ AUT-C: el log ES la idempotencia del motor (`automation_logs` solo tiene
// PRIMARY KEY (id) y la deduplicación del día siguiente se calcula sobre él).
// Si no se pudo escribir y el step termina «bien», Inngest lo memoiza y al día
// siguiente el candidato vuelve a salir. Lanzar hace que el step se reintente;
// el reenvío lo frena la Idempotency-Key de Resend (= id del log).
async function guardarLogOFallar(log: AutomationLog): Promise<void> {
  const r = await dbUpsertAutomationLog(log);
  if (!r.ok) {
    // El texto del error de BD va a Sentry, no al mensaje: lo que se lanza dentro
    // de un paso lo guarda Inngest (EE. UU.).
    Sentry.captureMessage('[automatizaciones] no se pudo guardar el log', {
      level: 'error', tags: { area: 'automatizaciones', tipo: 'guardar-log' }, extra: { logId: log.id, error: r.error },
    });
    throw new Error(`No se pudo guardar el log de automatización ${log.id} (detalle en Sentry)`);
  }
}

// Procesa UN candidato: decide resultado, redacta con IA si aplica, manda el
// email (con Idempotency-Key = id del log, para que un reintento no reenvíe) y
// persiste el log idempotente. Devuelve el log resultante. Es el cuerpo que va
// dentro de un step.run() por candidato: durable y reintentable en aislamiento.
export async function procesarCandidato(c: AutomationCandidato, opts: ProcesarOpts): Promise<AutomationLog> {
  const { studioId, studioNombre, marca, nowISO, dry, resend, whatsapp } = opts;
  const base = {
    id: logIdCandidato(studioId, c, nowISO),
    studioId,
    ruleId: c.rule.id,
    automatizacionId: null,
    ruleName: c.rule.nombre,
    socioId: c.socio?.id ?? null,
    socioNombre: c.socio ? `${c.socio.nombre} ${c.socio.apellidos}` : null,
    pasoIndex: 0,
    accion: c.accion,
    ejecutadoEn: nowISO,
    proximaAccionEn: c.proximaAccionEn,
    reciboId: c.reciboId ?? null,
  };

  let log: AutomationLog;
  // COBRAR_RECIBO y OFRECER_DESCUENTO nunca se ejecutan aquí — quedan
  // PENDIENTE_ADMIN a la espera de aprobación. NOTIFICAR_ADMIN es un insight.
  //
  // `detalle` = SIEMPRE nota interna (para la propietaria). `mensajeCliente` =
  // SIEMPRE el texto que recibiría la clienta si se envía, o null si no aplica
  // — nunca el mismo campo para las dos cosas (ese solapamiento era el bug).
  if (c.accion === 'ENVIAR_PUSH' && c.rule.trigger === 'PAGO_MENSUAL_DIA_10' && c.socio) {
    if (dry) {
      log = { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `[DRY RUN] Recordatorio mensual en la app → ${c.socio.nombre}`, mensajeCliente: null };
    } else {
      const resultado = await emitirRecordatorioPagoMensual(requireSupabaseAdmin(), {
        studioId, socioId: c.socio.id, mes: hoyEnEstudio(new Date(nowISO)).slice(0, 7),
      });
      // Solo `creado` y `ya-existia` cuentan como avisada este mes: el motor da por avisada a
      // quien tiene un log que no sea FALLIDO, así que un fallo anotado como éxito la dejaría
      // sin recordatorio hasta el mes siguiente.
      log = resultado === 'creado'
        ? { ...base, resultado: 'EJECUTADO' as ResultadoLog, mensajeCliente: null,
            detalle: 'Recordatorio creado en la app. El envío push respeta las preferencias y los dispositivos del cliente.' }
        : resultado === 'ya-existia'
          ? { ...base, resultado: 'EJECUTADO' as ResultadoLog, mensajeCliente: null,
              detalle: 'Ya se le había avisado este mes: no se repite.' }
          : resultado === 'sin-cuenta'
            ? { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: null,
                detalle: `${c.socio.nombre} no tiene cuenta en la app: no se le puede avisar. Se volverá a intentar cuando la tenga.` }
            : { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: null,
                detalle: 'No se ha creado el aviso (error al crearlo, o el cliente lo tiene desactivado en sus preferencias). Se reintentará en la próxima pasada.' };
    }
  } else if (c.accion === 'COBRAR_RECIBO') {
    log = { ...base, resultado: 'PENDIENTE_ADMIN' as ResultadoLog, detalle: c.notaInterna ?? '', mensajeCliente: null };
  } else if (c.accion === 'OFRECER_DESCUENTO' && c.contextoIA) {
    const nombre = String(c.contextoIA.nombre);
    const descuentoPct = Number(c.contextoIA.descuentoPct);
    // Fallback SIEMPRE apto para la clienta — nunca c.notaInterna (esa es la
    // frase "¿le enviamos una oferta...?" dirigida a la propietaria).
    const mensajeCliente = await redactarConIA(
      { tipo: 'REACTIVACION', nombre, diasSinVenir: Number(c.contextoIA.diasSinVenir), descuentoPct },
      fallbackReactivacion(nombre, descuentoPct, studioNombre),
      opts.conIA,
    );
    log = { ...base, resultado: 'PENDIENTE_ADMIN' as ResultadoLog, detalle: c.notaInterna ?? '', mensajeCliente };
  } else if (c.accion === 'PROPONER_PLAN' && c.contextoIA) {
    const nombre = String(c.contextoIA.nombre);
    const planSugerido = String(c.contextoIA.planSugerido);
    const precioSugerido = Number(c.contextoIA.precioSugerido);
    // Fallback SIEMPRE apto para la clienta — nunca c.notaInterna.
    const mensajeCliente = await redactarConIA(
      { tipo: 'CROSS_SELL', nombre, planActual: String(c.contextoIA.planActual), planSugerido, precioSugerido },
      fallbackCrossSell(nombre, planSugerido, precioSugerido, studioNombre),
      opts.conIA,
    );
    log = { ...base, resultado: 'PENDIENTE_ADMIN' as ResultadoLog, detalle: c.notaInterna ?? '', mensajeCliente };
  } else if (c.accion === 'NOTIFICAR_ADMIN') {
    // La condición era `NOTIFICAR_ADMIN && c.contextoIA`, y sólo un candidato de
    // los tres que emite el motor lleva contextoIA (CLASE_LLENA_RECURRENTE). Los
    // otros dos — "Pago pendiente sin resolver" (automation-engine.ts:225) y
    // "Socia nueva sin actividad" (:420) — caían por toda la cascada hasta el
    // guard de email y morían con FALLIDO "Falta el mensaje para la clienta":
    // un aviso dirigido a la propietaria rechazado por no traer texto para la
    // clienta. Nunca llegaban, y son justo los dos avisos de "llámala tú".
    // NOTIFICAR_ADMIN no tiene camino de envío a la clienta (mensajeCliente
    // siempre null, sin botón de enviar en la UI), así que su notaInterna basta:
    // la IA sólo aporta redacción cuando hay contexto para ella.
    // Lleva nombres que configura el estudio: con alguien que se opuso o limitó, o sin saberlo, no sale a la IA.
    const detalle = c.contextoIA && opts.sinOposicion === true
      ? await redactarConIA(
          { tipo: 'CLASE_LLENA', tipoClase: String(c.contextoIA.tipoClase), diaSemana: String(c.contextoIA.diaSemana), hora: String(c.contextoIA.hora), semanas: Number(c.contextoIA.semanas) },
          c.notaInterna ?? c.titulo,
          opts.conIA,
        )
      : (c.notaInterna ?? c.titulo);
    log = { ...base, resultado: 'PENDIENTE_ADMIN' as ResultadoLog, detalle, mensajeCliente: null };
  } else if (c.accion !== 'ENVIAR_EMAIL' && c.accion !== 'ENVIAR_WHATSAPP') {
    // ⚠️ Auditoría 2026-09-22 (AU-6 / E-11): esta cascada terminaba en un
    // `} else {` que ES el envío de email. Cualquier acción que no case con
    // ninguna rama anterior acaba mandándole un correo a la clienta — y
    // `AccionAutomatica` declara tres que ningún motor produce hoy
    // (`CREAR_NOTA`, `OFRECER_CLASE_GRATIS`, `ENVIAR_EJERCICIOS`) que la UI de
    // automatizaciones sí pinta con etiqueta e icono.
    //
    // Peor y más cercano: `OFRECER_DESCUENTO` y `PROPONER_PLAN` solo entran en
    // su rama `&& c.contextoIA`. Hoy el motor siempre lo rellena, pero si
    // dejara de hacerlo, la nota INTERNA («¿Le enviamos una oferta del 15 %?»)
    // caería hasta aquí y se la llevaría la clienta. Es exactamente el bug de
    // `NOTIFICAR_ADMIN` que documenta la rama de arriba, a un `if` de repetirse.
    //
    // Fallar explícito y visible en el log, nunca enviar «por defecto».
    log = {
      ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: null,
      detalle: `Acción sin camino de envío: ${c.accion}. No se ha enviado nada.`,
    };
  } else if (!c.socio) {
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'Acción sin cliente asociado', mensajeCliente: null };
  } else if (dry) {
    const destino = c.accion === 'ENVIAR_WHATSAPP' ? c.socio.telefono : c.socio.email;
    log = { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `[DRY RUN] ${c.titulo} → ${destino}`, mensajeCliente: c.mensajeCliente ?? null };
  } else if (c.accion === 'ENVIAR_WHATSAPP') {
    if (!c.mensajeCliente) {
      log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'Falta el mensaje para el cliente', mensajeCliente: null };
    } else if (!c.socio.telefono || !whatsapp) {
      // Sin teléfono o sin la integración de Meta conectada no hay forma de
      // mandarlo por WhatsApp. El motor solo elige este canal cuando SÍ hay
      // teléfono (ver automation-engine.ts), así que llegar aquí sin poder
      // enviar es un fallo real, no algo que debamos disfrazar reintentando por
      // email. El detalle dice CUÁL de las dos cosas falta: «no disponible» a
      // secas mandaba a la propietaria a revisar la ficha de la socia cuando lo
      // que faltaba era conectar su WhatsApp.
      log = { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: c.mensajeCliente,
        detalle: c.socio.telefono
          ? 'WhatsApp no conectado en este estudio (Configuración → Integraciones)'
          : `${c.socio.nombre} no tiene teléfono en su ficha` };
    } else {
      // Texto y no plantilla: `mensajeCliente` lo redacta la IA en cada
      // ejecución, así que no hay ningún cuerpo fijo que Meta pueda aprobar de
      // antemano (y un parámetro de plantilla ni admite saltos de línea). Fuera
      // de la ventana de 24 h Meta devuelve 131047, que se anota tal cual en el
      // log — antes ese log decía «Twilio» sobre un envío que nunca se intentó.
      const r = await whatsappMetaProvider(whatsapp).enviar({ to: c.socio.telefono, cuerpo: c.mensajeCliente });
      log = r.ok
        ? { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `WhatsApp enviado a ${c.socio.telefono}.`, mensajeCliente: c.mensajeCliente }
        : { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: r.error ?? 'Error al enviar por WhatsApp', mensajeCliente: c.mensajeCliente };
    }
  } else if (!c.socio.email) {
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'El cliente no tiene email registrado', mensajeCliente: null };
  } else if (esDominioReservado(c.socio.email)) {
    // Los dominios de ejemplo (RFC 2606) los rechaza Resend con "Invalid `to`
    // field. Please use our testing email address instead of domains like
    // example.com" — un error suyo, en inglés, que a la propietaria no le dice
    // nada. Cortamos antes: nos ahorramos la llamada y le decimos qué arreglar.
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: c.mensajeCliente ?? null,
      detalle: `${c.socio.nombre} tiene un email de ejemplo (${c.socio.email}), no una dirección real. Corrígelo en su ficha para que reciba los avisos.` };
  } else if (!c.mensajeCliente) {
    // ENVIAR_EMAIL sin mensajeCliente sería exactamente el patrón del bug si
    // se intentara enviar otra cosa por defecto — mejor fallar explícito.
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'Falta el mensaje para el cliente', mensajeCliente: null };
  } else if (!resend) {
    // Antes toda la ejecución del estudio lanzaba «Resend no configurado» y Inngest lo reintentaba y lo
    // enseñaba como fallo. Ya no tira abajo lo que no necesita Resend (el aviso en la app), pero esto
    // sigue sin poder pasar callado: un despliegue sin la clave dejaría de mandar correos sin que nadie
    // lo vea. Sentry lo agrupa en un solo aviso por el texto.
    Sentry.captureMessage('[automatizaciones] sin RESEND_API_KEY: el correo no se envía', {
      level: 'error', tags: { area: 'automatizaciones', tipo: 'sin-resend' }, extra: { studioId },
    });
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: c.mensajeCliente ?? null,
      detalle: 'No se ha podido enviar el email porque falta configurar Resend (RESEND_API_KEY).' };
  } else if (c.comercial && opts.emailsRotos?.has(normalizarEmail(c.socio.email))) {
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, mensajeCliente: c.mensajeCliente ?? null,
      detalle: `${c.socio.nombre} tiene el correo marcado como roto (rebote, queja o baja del proveedor): no se le escribe. Corrígelo en su ficha.` };
  } else {
    const email = c.socio.email;
    const html = correoAutomatizacion({
      socioNombre: c.socio.nombre,
      titulo: c.titulo,
      mensaje: c.mensajeCliente,
      marca,
      // I-5 (auditoría 19-ago): el motor clásico renderizaba esto SIN
      // unsubscribeUrl para sus dos candidatos comerciales (AUSENCIA_DIAS/
      // NUEVA_SOCIA sin aprobación humana — computeAutomationCandidatos ya
      // exige consentimiento vigente para que lleguen aquí). El resto
      // (PAGO_PENDIENTE_DIAS, CLASE_MANANA, RENOVACION_COBRADA) son avisos de
      // servicio, no comerciales — LSSI no les exige enlace de baja, y
      // dárselo insinuaría que dejar de recibirlos es opcional.
      ...(c.comercial ? { unsubscribeUrl: `${appUrl()}/api/marketing/baja?token=${firmarBajaMarketing(studioId, c.socio.id)}` } : {}),
    });
    // Un 429 (u otro fallo transitorio de Resend) no debe perderse como
    // FALLIDO permanente — ver lib/emails/resend-reintentos.ts (dentro de
    // resendEmailProvider).
    const r = await resendEmailProvider(resend!).enviar({
      to: email,
      subject: c.titulo,
      html,
      studioNombre,
      // Idempotency-Key: si el step se reintenta tras enviar pero antes de
      // memoizar, Resend reconoce la clave y NO reenvía el email.
      idempotencyKey: base.id,
    });
    if (!r.ok) {
      log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: r.error ?? 'Error al enviar por Resend', mensajeCliente: c.mensajeCliente };
    } else {
      log = { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `Email enviado a ${c.socio.email}: "${c.titulo}"`, mensajeCliente: c.mensajeCliente, proveedorId: r.id ?? null };
    }
  }

  // Marca el log como parte de la señal "socia inactiva" para que el motor de
  // marketing (INACTIVIDAD_30D) pueda deduplicar en cruz — ver
  // docs/marketing-solape-motores-diseno.md §2 y senales-inactividad.ts.
  if (c.marcaInactividad) log = { ...log, detalle: `${MARCA_INACTIVIDAD} ${log.detalle}` };

  if (!dry) await guardarLogOFallar(log);
  return log;
}

// Envía una candidata de MARKETING (Automatizacion con asunto/mensaje del
// usuario) y persiste el log en automation_logs (ruleId = id de la
// automatización, para dedup y contador). Idempotency-Key por id de log.
export async function procesarCandidatoMkt(c: AutomatizacionMktCandidato, opts: ProcesarOpts): Promise<AutomationLog> {
  const { studioId, marca, nowISO, dry, resend, whatsapp } = opts;
  const accionLog: AutomationLog['accion'] =
    c.canal === 'WHATSAPP' ? 'ENVIAR_WHATSAPP' : c.canal === 'NOTIFICACION' ? 'NOTIFICAR_ADMIN' : 'ENVIAR_EMAIL';
  const base = {
    // ⚠️ Auditoría 2026-09-23 (AUT-2): aquí iba `-${index}-`, la posición en el
    // array. Es exactamente el patrón que AU-1 documentó y arregló en
    // `procesarCandidato`, y que quedó sin aplicar en el gemelo de marketing.
    // La terna (automatizacionId, socioId, día) YA identifica la instancia
    // unívocamente; añadirle el índice hacía que, si el orden de `mktCandidatos`
    // cambiaba entre dos ejecuciones del mismo día (otra socia entra o sale del
    // filtro), la MISMA (automatización, socia, día) generara DOS ids: el
    // `dbUpsertAutomationLog` creaba dos filas en vez de deduplicar, y como el
    // `idempotencyKey` que ve Resend es `base.id`, Resend reenviaba el mismo
    // correo comercial a la misma socia el mismo día.
    id: `mkt-${studioId}-${c.automatizacion.id}-${c.socio.id}-${nowISO.slice(0, 10)}`,
    studioId,
    // S-2: va en su propia columna, no en ruleId. Antes se metía aquí el id de
    // la automatización (`auto-*`), que violaba la FK a automation_rules: el log
    // NO se persistía y el dedup de marketing se quedaba sin datos, reenviando
    // el mismo mensaje a la misma socia en cada ejecución del cron.
    ruleId: null,
    automatizacionId: c.automatizacion.id,
    ruleName: c.automatizacion.nombre,
    socioId: c.socio.id,
    socioNombre: `${c.socio.nombre} ${c.socio.apellidos}`,
    pasoIndex: 0,
    accion: accionLog,
    ejecutadoEn: nowISO,
    proximaAccionEn: null,
    reciboId: null,
  };

  let log: AutomationLog;
  if (dry) {
    const destino = c.canal === 'WHATSAPP' ? c.socio.telefono : c.canal === 'NOTIFICACION' ? 'equipo (interno)' : c.socio.email;
    log = { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `[DRY RUN] ${c.asunto} → ${destino}` };
  } else if (c.canal === 'NOTIFICACION') {
    // Aviso interno para el equipo: NUNCA se construye a partir de
    // asunto/mensaje de la automatización (esos están redactados en segunda
    // persona para la socia — reusarlos aquí tal cual sería el mismo tipo de
    // mezcla interno/cliente que el bug de OFRECER_DESCUENTO, solo que al
    // revés). Se genera un texto propio, siempre inequívocamente interno.
    // Migrado al Notification Engine: escribía en la tabla legacy
    // `notificaciones`, que ya no lee ninguna superficie (la campana y la bandeja
    // usan el motor) → estos avisos se perdían sin que nadie los viera.
    let error: { message: string } | null = null;
    try {
      const { publish } = await import('@/lib/notifications/engine');
      const { EVENTOS } = await import('@/lib/notifications/catalog');
      await publish({
        type: EVENTOS.AUTOMATIZACION_DISPARADA,
        studioId,
        data: {
          automatizacion: c.automatizacion.nombre,
          socia: `${c.socio.nombre} ${c.socio.apellidos}`.trim(),
          socioId: c.socio.id,
        },
        resource: { type: 'socio', id: c.socio.id },
        dedupKey: `automatizacion:${base.id}`,
      });
    } catch (e) {
      error = { message: e instanceof Error ? e.message : 'error al publicar el aviso' };
    }
    log = error
      ? { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: error.message }
      : { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `Aviso interno creado para el equipo sobre ${c.socio.nombre}.` };
  } else if (c.canal === 'WHATSAPP') {
    // WhatsApp por la Meta Cloud API del PROPIO estudio. Sin idempotency-key
    // nativo: la garantía anti-reenvío es la memoización del step.run (Inngest no
    // re-ejecuta un step ya completado) + el dedup por automation_logs del motor.
    // Gap residual (envío OK y caída antes de memoizar) igual que cualquier
    // side-effect sin clave; aceptable para MVP.
    if (!whatsapp) {
      log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'WhatsApp no conectado en este estudio (Configuración → Integraciones)' };
    } else {
      // ⚠️ Auditoría 22ª pasada (3-sep-2026). Este camino es el del motor de
      // MARKETING: todo lo que sale por aquí es comunicación comercial. El
      // gemelo de email lleva `unsubscribeUrl` en las dos ramas por LSSI art.
      // 21; este no llevaba NADA — ni enlace, ni "responde BAJA", ni
      // equivalente. La única vía de baja (`/api/marketing/baja`) viajaba solo
      // por correo, así que retirar el consentimiento no era tan fácil como
      // darlo (RGPD art. 7.3). Se añade el mismo enlace firmado al final del
      // mensaje. Hoy hay 0 automatizaciones activas en producción: esto se
      // cierra ANTES de que la primera dueña encienda una, no después.
      const baja = `${appUrl()}/api/marketing/baja?token=${firmarBajaMarketing(opts.studioId, c.socio.id)}`;
      // Texto y no plantilla: asunto, mensaje y el enlace de baja los compone
      // la propietaria y cambian con cada automatización — no hay cuerpo fijo
      // que aprobar, y las tres líneas separadas por saltos no caben en un
      // parámetro de plantilla de Meta. Fuera de la ventana de 24 h, 131047.
      const r = await whatsappMetaProvider(whatsapp).enviar({
        to: c.socio.telefono,
        cuerpo: `${c.asunto}\n\n${c.mensaje}\n\nPara dejar de recibir estos mensajes: ${baja}`,
      });
      log = r.ok
        ? { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `WhatsApp enviado a ${c.socio.telefono}: "${c.asunto}"` }
        : { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: r.error ?? 'Error al enviar por WhatsApp' };
    }
  } else if (!c.socio.email) {
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: 'El cliente no tiene email registrado' };
  } else if (esDominioReservado(c.socio.email)) {
    // Mismo corte que procesarCandidato (arriba) — sin él, este camino
    // (marketing) dejaba pasar el email a Resend y devolvía crudo su error
    // en inglés ("Invalid `to` field...") a la propietaria.
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog,
      detalle: `${c.socio.nombre} tiene un email de ejemplo (${c.socio.email}), no una dirección real. Corrígelo en su ficha para que reciba los avisos.` };
  } else if (opts.emailsRotos?.has(normalizarEmail(c.socio.email))) {
    log = { ...base, resultado: 'FALLIDO' as ResultadoLog,
      detalle: `${c.socio.nombre} tiene el correo marcado como roto (rebote, queja o baja del proveedor): no se le escribe. Corrígelo en su ficha.` };
  } else {
    const html = correoAutomatizacion({
      socioNombre: c.socio.nombre, titulo: c.asunto, mensaje: c.mensaje, marca,
      // LSSI: toda comunicación comercial lleva enlace de baja.
      unsubscribeUrl: `${appUrl()}/api/marketing/baja?token=${firmarBajaMarketing(opts.studioId, c.socio.id)}`,
    });
    // Mismo reintento ante fallos transitorios que en procesarCandidato (ver
    // resendEmailProvider).
    const r = await resendEmailProvider(resend!).enviar({
      to: c.socio.email, subject: c.asunto, html, studioNombre: opts.studioNombre, idempotencyKey: base.id,
    });
    log = !r.ok
      ? { ...base, resultado: 'FALLIDO' as ResultadoLog, detalle: r.error ?? 'Error al enviar por Resend' }
      : { ...base, resultado: 'EJECUTADO' as ResultadoLog, detalle: `Email enviado a ${c.socio.email}: "${c.asunto}"`, proveedorId: r.id ?? null };
  }

  // Marca el log como parte de la señal "socia inactiva" para que el motor
  // clásico (AUSENCIA_DIAS) pueda deduplicar en cruz — ver
  // docs/marketing-solape-motores-diseno.md §2 y senales-inactividad.ts.
  if (c.marcaInactividad) log = { ...log, detalle: `${MARCA_INACTIVIDAD} ${log.detalle}` };

  if (!dry) await guardarLogOFallar(log);
  return log;
}

// Estudios no suspendidos con alguna regla o automatización que haga algo.
async function estudiosConAlgoActivo() {
  // `suspendido_en`: un estudio suspendido por impago/abuso no debe seguir
  // recibiendo mensajes automáticos con IA a nombre del negocio.
  // Paginado: sin él, PostgREST corta a 1.000 en silencio y pasado ese
  // punto habría estudios que no reciben NINGUNA automatización, sin error.
  const { data, error } = await fetchAllRows<{ id: string; nombre: string; color_primario: string | null; logo_url: string | null }>(
    '(global)', 'studios',
    (from, to) => requireSupabaseAdmin().from('studios')
      .select('id, nombre, color_primario, logo_url').is('suspendido_en', null).order('id').range(from, to),
  );
  if (error) throw new Error(error.message);

  // Solo abre evento para los estudios con algo que ejecutar: alguna regla o
  // automatización activa. Los dos motores descartan todo lo demás
  // (`automationRules.filter(r => r.activa)` y `automatizaciones.filter(x =>
  // x.activa …)`), así que un estudio sin ninguna activa gastaba su run y dos
  // steps cada día —incluida la carga pesada del estudio— para no hacer nada.
  const [reglas, automatizaciones] = await Promise.all([
    fetchAllRows<{ studio_id: string; trigger: TriggerRule }>('(global)', 'automation_rules',
      (from, to) => requireSupabaseAdmin().from('automation_rules').select('studio_id, trigger').eq('activa', true).order('id').range(from, to)),
    fetchAllRows<{ studio_id: string }>('(global)', 'automatizaciones',
      (from, to) => requireSupabaseAdmin().from('automatizaciones').select('studio_id').eq('activa', true).order('id').range(from, to)),
  ]);
  if (reglas.error) throw new Error(reglas.error.message);
  if (automatizaciones.error) throw new Error(automatizaciones.error.message);
  // Una regla opcional (P3.10) con su interruptor apagado para ese estudio
  // no hace nada: el motor la salta. Sin esto, encenderla abriría un run
  // diario para nada.
  const reglasQueHacenAlgo = reglas.data.filter(r => reglaEjecutable(r.trigger, reglasOpcionalesEncendidas(r.studio_id)));
  const conAlgoActivo = new Set([...reglasQueHacenAlgo, ...automatizaciones.data].map(r => r.studio_id));
  return data.filter(s => conAlgoActivo.has(s.id));
}

// ═══════════════════════════════════════════════════════════════════════════
// Función 1 · DISPATCHER (cron)
// Reemplaza el Vercel Cron de /api/cron/automatizaciones. Lista los estudios y
// hace fan-out: un evento por estudio. Así cada tenant se procesa aislado, con
// reintentos propios, y un estudio que peta no arrastra a los demás (P0-8).
// ═══════════════════════════════════════════════════════════════════════════
export const COLA_AUTOMATIZACIONES = 'automatizaciones';
const CONCURRENCIA = 5;

export const automatizacionesDispatcher = inngest.createFunction(
  // misma hora que el Vercel Cron anterior (UTC). En v4 los triggers van
  // dentro de las options, y el handler es el 2º argumento.
  { id: 'automatizaciones-dispatcher', triggers: [{ cron: '0 7 * * *' }] },
  async ({ step }) => {
    const modo = modoColaAutomatizaciones();
    // Service-role, igual que decisionDispatcher: este código corre sin sesión,
    // así que con el cliente anónimo RLS devolvería CERO estudios y el cron
    // "completaría" sin procesar a nadie — en silencio y para todos los tenants.
    // La hora va dentro de este mismo step (un step menos por tic). Id nuevo a
    // propósito: devuelve otra forma, y con el id viejo una ejecución a medias
    // durante un despliegue recuperaría el array guardado y el fan-out fallaría.
    const { nowISO, studios } = await step.run('list-studios-con-hora', async () => {
      const nowISO = new Date().toISOString();
      const studios = await estudiosConAlgoActivo();
      const dia = hoyEnEstudio(new Date(nowISO));
      const fuera = studios.filter(s => !vaPorCola(modo, s.id, dia));
      if (modo !== 'drenar') return { nowISO, studios: fuera };
      // `drenar`: quien ya tiene tarea de hoy la termina en la cola; no corre también aquí.
      const conTarea = await estudiosConTareaDe(dia);
      return { nowISO, studios: fuera.filter(s => !conTarea.has(s.id)) };
    });

    const hoy = hoyEnEstudio(new Date());
    const porInngest = (s: { id: string }) => !vaPorCola(modo, s.id, hoy);
    await enviarFanOutEnLotes(
      step, 'fan-out-estudios', EVENTS.AUTOMATIZACIONES_ESTUDIO, studios,
      (s: { id: string; nombre: string; color_primario: string | null; logo_url: string | null }) =>
        ({ studioId: s.id, studioNombre: s.nombre, studioColor: s.color_primario, studioLogo: s.logo_url, nowISO, dry: false }),
      porInngest,
    );
    if (!studios.every(porInngest)) await encolarTardios(step, () => encolarAutomatizacionesDelDia(new Date()));

    if (modo === 'off' && !hayProtegidos()) return { estudios: studios.length, ejecutadoEn: nowISO };
    // Los de la cola, en su paso y DESPUÉS del reparto: si la cola falla, los demás ya salieron.
    let enCola = 0;
    let falloCola: unknown = null;
    if (modo === 'on' || hayProtegidos()) {
      try {
        enCola = await step.run('encolar-automatizaciones', async () => {
          try {
            return await encolarAutomatizacionesDelDia(new Date(nowISO));
          } catch (err) {
            // El cron de 10 min lo vuelve a intentar durante todo el día.
            Sentry.captureException(err, { tags: { area: 'cola' } });
            throw new Error('cola_no_disponible');
          }
        });
      } catch (err) {
        // Se despierta igualmente a los que sí quedaron encolados; el fallo se relanza después.
        falloCola = err;
      }
    }
    await step.sendEvent('despertar-cola', ticks(CONCURRENCIA));
    if (falloCola) throw falloCola;
    return { estudios: studios.length, enCola, ejecutadoEn: nowISO };
  }
);


// ═══════════════════════════════════════════════════════════════════════════
// Función 2 · PROCESAR ESTUDIO (evento)
// Un run por estudio, en LOTES. Inngest (EE. UU.) guarda todo lo que devuelve un
// `step.run` y los errores que lanza: por eso los datos del estudio y el cálculo
// de candidatos viven DENTRO del paso `procesar-lote-N`, y lo único que sale de
// él son ids, contadores y fechas (ver lotes-automatizaciones.ts). Nombre, email,
// teléfono, mensajes y notas nunca cruzan la frontera del paso.
//
// Idempotencia / reanudación: `procesarCandidato*` ya persiste un log con id
// determinista y Resend recibe ese id como Idempotency-Key; el motor excluye lo
// ya registrado (no FALLIDO) al recalcular. Si el run se cae a mitad, un lote
// memoizado no se repite y uno a medias se recalcula sin reenviar lo enviado.
// concurrency limita cuántos estudios se procesan a la vez (evita reventar
// Resend/Anthropic/PostgREST con 500k tenants a la vez).
// ═══════════════════════════════════════════════════════════════════════════

// Fallo de una lectura de BD dentro de un paso: la causa a Sentry y un mensaje
// fijo a Inngest (que guarda lo que se lanza, y el texto de un error de BD no
// tiene por qué estar libre de datos).
function lecturaFallida(donde: string, error: { message: string }): never {
  Sentry.captureMessage(`[automatizaciones] fallo leyendo ${donde}`, {
    level: 'error', tags: { area: 'automatizaciones', tipo: 'lectura' }, extra: { error: error.message },
  });
  throw new Error(`${donde}: lectura fallida (detalle en Sentry)`);
}

interface ArgsLote {
  n: number;
  studioId: string;
  studioNombre: string;
  nowISO: string;
  dry: boolean;
  resend: Resend | null;
  whatsapp: WhatsAppDelEstudio | null;
  conIA: boolean;
  /** Claves (solo ids) ya tratadas en esta ejecución. */
  yaTratadas: readonly string[];
  /** Mayor `logsVistos` de los lotes anteriores (0 en el primero). */
  minLogs: number;
}

type ItemLote =
  | { tipo: 'c'; clave: string; c: AutomationCandidato }
  | { tipo: 'm'; clave: string; c: AutomatizacionMktCandidato };

// Cuerpo de un paso `procesar-lote-N`. Lee el estudio, calcula los candidatos de
// los dos motores (puros, sin tocar), descarta los ya tratados, toma los
// primeros TAM_LOTE y los procesa. NADA de lo leído sale de aquí: solo ids,
// contadores y `quedan`.
async function procesarLoteEstudio(a: ArgsLote): Promise<ResultadoLote> {
  const { studioId, studioNombre, nowISO, dry, resend, whatsapp, conIA } = a;
  const now = new Date(nowISO);

  const [d, marcaEstudio] = await Promise.all([
    fetchAllStudioDataServidor(studioId),
    resolverMarcaEstudio(studioId),
  ]);
  // Guarda de integridad (solo números): ver `verificarLecturaLogs`.
  const logsVistos = d.automationLogs.length + d.automationLogsHistorico.length;
  verificarLecturaLogs(logsVistos, a.minLogs);
  exigirHistorialCompleto(d.datosIncompletos);
  const marca: MarcaCorreo = marcaCorreoDesde(marcaEstudio, studioNombre);
  // Minimizado: los motores no leen NIF, dirección, firma ni campos libres.
  const socios = minimizarSocios(d.socios);

  // Guard de consentimiento (art. 7.4 RGPD, docs/marketing-integrations-arquitectura.md
  // §7): select TARGETED con el texto completo — `socios` (arriba) NO lo trae,
  // mismo motivo que aceptacion_version (ver FilaSocioPanel). I-5: alimenta a
  // los dos motores (el clásico también manda ENVIAR_EMAIL comerciales).
  //
  // ⚠️ Auditoría 2026-09-22 (AU-2): sin paginar, PostgREST corta en 1.000 filas
  // EN SILENCIO y las socias que no entren quedan sin consentimiento a ojos del
  // guard. Se pagina a mano (no con `fetchAllRows`: vive en el módulo del
  // cliente de navegador).
  const consentimientosMarketing = new Map<string, string>();
  const admin = requireSupabaseAdmin();
  const TAM = 1000;
  for (let desde = 0; ; desde += TAM) {
    const { data: rows, error } = await admin.from('socios')
      .select('id, consentimiento_marketing_texto').eq('studio_id', studioId)
      .order('id').range(desde, desde + TAM - 1);
    // El error NO se traga: un `rows` null daría un lote vacío y el guard dejaría
    // fuera a todas las socias restantes sin rastro. Lanzar deja que Inngest
    // reintente el paso (la causa va a Sentry, no al mensaje).
    if (error) lecturaFallida('consentimientos', error);
    const filas = (rows ?? []) as { id: string; consentimiento_marketing_texto: string | null }[];
    for (const row of filas) {
      if (row.consentimiento_marketing_texto) consentimientosMarketing.set(row.id, row.consentimiento_marketing_texto);
    }
    if (filas.length < TAM) break;
  }
  const textoConsentimientoVigente = textoConsentimientoMarketing({ nombre: studioNombre });

  // Puros y deterministas.
  const clasicos = computeAutomationCandidatos(
    {
      automationRules: d.automationRules,
      automationLogs: d.automationLogs,
      // AU-3: índice "de por vida" para los triggers/checks sin ventana propia
      // (ver el comentario de fetchCriticalStudioDataCon en supabase-data.ts).
      automationLogsHistorico: d.automationLogsHistorico,
      socios,
      reservas: d.reservas,
      recibos: d.recibos,
      sesiones: d.sesiones,
      tiposClase: d.tiposClase,
      suscripciones: d.suscripciones,
      planesTarifa: d.planesTarifa,
      consentimientosMarketing,
      textoConsentimientoVigente,
      // P3.10: regla opcional con su interruptor apagado → el motor la salta.
      reglasOpcionalesEncendidas: new Set(reglasOpcionalesEncendidas(studioId)),
    },
    now,
  );
  // Antes se calculaban fuera de cualquier paso y los candidatos de marketing
  // salían de aquí con el resto; las automatizaciones usan `socios` minimizados.
  const mkt = computeAutomatizacionMktCandidatos(
    {
      automatizaciones: d.automatizaciones, automationLogs: d.automationLogs,
      automationLogsHistorico: d.automationLogsHistorico,
      socios,
      suscripciones: d.suscripciones, reservas: d.reservas, sesiones: d.sesiones, citas: d.citas,
      consentimientosMarketing, textoConsentimientoVigente,
    },
    now,
  );

  // Se lee ahora, justo antes de enviar. Si falla, el marketing por comportamiento
  // espera a otra pasada y los avisos de cobros y clases salen igual.
  const opuestas = await leerSinMarketing(requireSupabaseAdmin(), studioId).catch(e => { Sentry.captureException(e); return null; });

  // Intercalados (no clásicos y luego marketing): ver MAX_LOTES (inanición).
  const items: ItemLote[] = intercalar(
    sinOpuestas(clasicos, c => c.rule.trigger, opuestas).map((c): ItemLote => ({ tipo: 'c', clave: claveCandidatoClasico(c), c })),
    sinOpuestas(mkt, c => c.automatizacion.trigger, opuestas).map((c): ItemLote => ({ tipo: 'm', clave: claveCandidatoMkt(c), c })),
  );
  const { lote, quedan } = seleccionarLote(items, a.yaTratadas, TAM_LOTE);

  // AUT-4: qué direcciones de ESTE lote están rotas (solo las de sus candidatas).
  // El paso nunca devuelve direcciones: `idsConEmailRoto` da ids y el conjunto de
  // emails se reconstruye aquí dentro con las fichas que ya tenemos.
  const sociasComerciales = lote.flatMap(i => i.tipo === 'c' && i.c.comercial && i.c.socio ? [i.c.socio] : []);
  const sociasEmailMkt = lote.flatMap(i => i.tipo === 'm' && i.c.canal === 'EMAIL' ? [i.c.socio] : []);
  const [idsRotosClasico, idsRotosMkt] = await Promise.all([
    idsConEmailRoto(sociasComerciales),
    idsConEmailRoto(sociasEmailMkt),
  ]);
  const emailsRotosClasico = emailsDeIds(sociasComerciales, idsRotosClasico);
  const emailsRotosMkt = emailsDeIds(sociasEmailMkt, idsRotosMkt);

  const out = resultadoLoteVacio();
  out.quedan = quedan;
  out.logsVistos = logsVistos;
  for (const item of lote) {
    out.claves.push(item.clave);
    if (item.tipo === 'c') {
      const l = await procesarCandidato(item.c, { studioId, studioNombre, conIA, sinOposicion: opuestas?.size === 0, marca, nowISO, dry, resend, whatsapp, emailsRotos: emailsRotosClasico });
      anotarClasico(out, { ruleId: item.c.rule.id, accion: item.c.accion }, l.resultado);
    } else {
      const l = await procesarCandidatoMkt(item.c, { studioId, studioNombre, conIA, marca, nowISO, dry, resend, whatsapp, emailsRotos: emailsRotosMkt });
      anotarMkt(out, item.c.automatizacion.id, l.resultado);
    }
  }
  return out;
}

export const procesarEstudioAutomatizaciones = inngest.createFunction(
  {
    id: 'automatizaciones-estudio',
    triggers: [{ event: EVENTS.AUTOMATIZACIONES_ESTUDIO }],
    // Máximo del plan free de Inngest (5). Limita cuántos estudios se procesan
    // a la vez para no reventar Resend/Anthropic/PostgREST. Al subir de plan se
    // puede elevar.
    concurrency: { limit: CONCURRENCIA },
    retries: 3,
  },
  async (ctx) => {
    const { event, step } = ctx;
    const { studioId, studioNombre, nowISO, dry } = event.data as {
      studioId: string; studioNombre: string; studioColor: string | null; studioLogo: string | null; nowISO: string; dry: boolean;
    };
    if (retirado(ctx, studioId)) return { retirado: 1 };
    return procesarAutomatizacionesDeEstudio(step as unknown as Paso, studioId, studioNombre, nowISO, dry);
  }
);

// El trabajo de un estudio, igual para los dos transportes: solo cambia quién guarda cada paso.
async function procesarAutomatizacionesDeEstudio(step: Paso, studioId: string, studioNombre: string, nowISO: string, dry: boolean) {

    const apiKey = process.env.RESEND_API_KEY;
    const resend = apiKey && !apiKey.startsWith('re_XXXX') ? new Resend(apiKey) : null;
    // WhatsApp del PROPIO estudio, leído FUERA de cualquier `step.run` a
    // propósito: lo que devuelve un step lo persiste Inngest como estado de la
    // ejecución, y el token de Meta de un cliente no tiene por qué acabar ahí.
    // Releerlo en cada replay cuesta una consulta.
    //
    // A diferencia de Resend, `null` NO tumba la tanda: WhatsApp es de cada
    // estudio, así que no tenerlo es lo normal —la mayoría solo usa email— y
    // reventar aquí dejaría sin automatizaciones de correo a todo el que no lo
    // haya conectado. Cada candidato de canal WhatsApp lo registra como FALLIDO
    // con el motivo, que es donde la propietaria puede verlo.
    const whatsapp = whatsappDelEstudio(await dbGetIntegracionConfig(studioId, 'WHATSAPP'));
    // Igual que WhatsApp, fuera de un step: un booleano que se relee en cada
    // replay. Si no se puede leer, `false` (falla cerrado: texto de serie).
    const conIA = await dbRedaccionIaActiva(studioId);

    // Bucle de lotes. Cada `procesar-lote-${n}` lee el estudio, calcula los
    // candidatos y procesa los primeros TAM_LOTE que no estén en `tratadas`;
    // devuelve solo ids/contadores. Se repite hasta `quedan === false` o hasta
    // MAX_LOTES (el resto lo retoma el cron de mañana: la dedup por logs excluye
    // lo ya enviado). `tratadas` evita que los FALLIDO (y todo en `dry`, que no
    // escribe logs) se reintenten en bucle dentro de esta misma ejecución.
    //
    // Ids de paso NUEVOS a propósito (`procesar-lote-N`, y los de contadores
    // abajo): una ejecución que empezó antes de este despliegue memoizó
    // `fetch-data`/`candidato-*`/`mkt-*` con otra forma, y reutilizar esos ids la
    // haría leer datos con una forma que ya no existe. Con ids nuevos los pasos
    // recalculan, y la dedup por `automation_logs` excluye lo que la ejecución
    // vieja ya envió: no hay reenvíos.
    const total = resultadoLoteVacio();
    for (let n = 0; n < MAX_LOTES; n++) {
      const r = await step.run(`procesar-lote-${n}`, async () => {
        try {
          return await procesarLoteEstudio({ n, studioId, studioNombre, nowISO, dry, resend, whatsapp, conIA, yaTratadas: total.claves, minLogs: total.logsVistos });
        } catch (e) {
          // Guarda de integridad: su mensaje es fijo y no lleva datos; se deja
          // pasar tal cual para que el reintento de Inngest sea legible.
          if (e instanceof LecturaParcialLogsError) {
            Sentry.captureException(e, { tags: { area: 'automatizaciones', fn: 'procesar-lote' }, extra: { studioId, lote: n } });
            throw e;
          }
          // Lo que se lanza dentro de un paso lo guarda Inngest (EE. UU.), mensaje
          // y traza incluidos, y un error de BD o de un proveedor puede arrastrar
          // nombres, emails o textos. La causa real va a Sentry; a Inngest solo
          // llega un mensaje fijo.
          Sentry.captureException(e, { tags: { area: 'automatizaciones', fn: 'procesar-lote' }, extra: { studioId, lote: n } });
          throw new Error(`automatizaciones: fallo procesando el lote ${n} (detalle en Sentry)`);
        }
      });
      acumularLote(total, r);
      if (!r.quedan || r.claves.length === 0) break;
    }
    // Tope agotado con candidatos pendientes: se avisa y se devuelve el flag; el
    // resto lo retoma el cron de mañana (ver MAX_LOTES).
    const topeAlcanzado = total.quedan;
    if (topeAlcanzado) {
      Sentry.captureMessage('[automatizaciones] tope de lotes alcanzado: quedan candidatos para la próxima ejecución', {
        level: 'warning', tags: { area: 'automatizaciones', tipo: 'tope-lotes' }, extra: { studioId, maxLotes: MAX_LOTES },
      });
    }

    // Contadores «Ejecutada N veces» (AU-12: solo EJECUTADO). Lo que devolvieron
    // los lotes no basta: si un lote falla a mitad y se reintenta, los envíos que
    // ya había hecho no vuelven a salir como candidatos y no se sumarían. La
    // fuente de verdad son los propios logs: todos los de esta ejecución llevan
    // `ejecutado_en = nowISO` (lo fija el evento; lo escriben tal cual los dos
    // `procesarCandidato*`). Se cuenta por regla (`rule_id`) y por automatización
    // (`automatizacion_id`). Como suelo se conserva lo que sumaron los lotes
    // (`combinarContadores`), por si el filtro por fecha no casara.
    //
    // Los pasos devuelven solo id → número. El valor base ya no viaja con los datos
    // del estudio: `leer-contadores` lo lee aparte y la escritura usa ese valor
    // memoizado, así que reintentarla es idempotente (base + envíos de esta tanda).
    if (!dry && total.claves.length > 0) {
      const enBD = await step.run('contar-ejecutados', async () => {
        const db = requireSupabaseAdmin();
        const reglas: Record<string, number> = {};
        const automatizaciones: Record<string, number> = {};
        const TAM = 1000;
        for (let desde = 0; ; desde += TAM) {
          const { data, error } = await db.from('automation_logs').select('rule_id, automatizacion_id')
            .eq('studio_id', studioId).eq('resultado', 'EJECUTADO').eq('ejecutado_en', nowISO)
            .order('id').range(desde, desde + TAM - 1);
          if (error) lecturaFallida('contador de ejecutados', error);
          const filas = (data ?? []) as { rule_id: string | null; automatizacion_id: string | null }[];
          for (const f of filas) {
            if (f.rule_id) reglas[f.rule_id] = (reglas[f.rule_id] ?? 0) + 1;
            if (f.automatizacion_id) automatizaciones[f.automatizacion_id] = (automatizaciones[f.automatizacion_id] ?? 0) + 1;
          }
          if (filas.length < TAM) break;
        }
        return { reglas, automatizaciones };
      });
      const fired = {
        reglas: combinarContadores(enBD.reglas, total.firedPorRegla),
        automatizaciones: combinarContadores(enBD.automatizaciones, total.firedPorAuto),
      };
      const idsReglas = Object.keys(fired.reglas);
      const idsAutos = Object.keys(fired.automatizaciones);

      if (idsReglas.length > 0 || idsAutos.length > 0) {
        const bases = await step.run('leer-contadores', async () => {
          const db = requireSupabaseAdmin();
          const reglas: Record<string, number> = {};
          const automatizaciones: Record<string, number> = {};
          if (idsReglas.length > 0) {
            const { data, error } = await db.from('automation_rules').select('id, ejecutada_veces')
              .eq('studio_id', studioId).in('id', idsReglas);
            if (error) lecturaFallida('contadores de reglas', error);
            for (const f of (data ?? []) as { id: string; ejecutada_veces: number | null }[]) reglas[f.id] = f.ejecutada_veces ?? 0;
          }
          if (idsAutos.length > 0) {
            const { data, error } = await db.from('automatizaciones').select('id, ejecutadas')
              .eq('studio_id', studioId).in('id', idsAutos);
            if (error) lecturaFallida('contadores de automatizaciones', error);
            for (const f of (data ?? []) as { id: string; ejecutadas: number | null }[]) automatizaciones[f.id] = f.ejecutadas ?? 0;
          }
          return { reglas, automatizaciones };
        });

        if (idsReglas.length > 0) {
          await step.run('actualizar-contadores-reglas', async () => {
            for (const [ruleId, count] of Object.entries(fired.reglas)) {
              await dbUpdateAutomationRuleServidor(ruleId, studioId, { ejecutadaVeces: (bases.reglas[ruleId] ?? 0) + count, ultimaEjecucion: nowISO });
            }
          });
        }
        if (idsAutos.length > 0) {
          await step.run('actualizar-contadores-automatizaciones', async () => {
            for (const [autoId, count] of Object.entries(fired.automatizaciones)) {
              await dbUpdateAutomatizacionServidor(autoId, studioId, { ejecutadas: (bases.automatizaciones[autoId] ?? 0) + count });
            }
          });
        }
      }
    }

    return {
      studioId,
      emailsEnviados: total.ejecutados, fallidos: total.fallidos, cobrosPropuestos: total.cobrosPropuestos,
      mktEnviados: total.mktEnviados, mktFallidos: total.mktFallidos, quedan: total.quedan, topeAlcanzado,
    };
}

// ═══ Transporte por la cola interna (apagado) ═══════════════════════════════

/** Estudios con la tarea de ese día ya creada, esté como esté. */
async function estudiosConTareaDe(dia: string): Promise<Set<string>> {
  const { data, error } = await (requireSupabaseAdmin() as unknown as SupabaseClient).from('cola_tareas')
    .select('clave').eq('tipo', COLA_AUTOMATIZACIONES).like('clave', `%@${dia}`);
  if (error) lecturaFallida('tareas de la cola', error);
  return new Set(((data ?? []) as { clave: string }[]).map(f => f.clave.split('@')[0]));
}

// Solo la pasada automática: todos sus registros llevan la hora de su cron (07:00 UTC). Así «Ejecutar
// ahora», a otra hora, no cuenta como el día hecho.
async function corrioHoyEnInngest(studioId: string, dia: string): Promise<boolean> {
  const { data, error } = await requireSupabaseAdmin().from('automation_logs')
    .select('id').eq('studio_id', studioId)
    .gte('ejecutado_en', `${dia}T07:00:00Z`).lt('ejecutado_en', `${dia}T07:15:00Z`).limit(1);
  if (error) lecturaFallida('registro de hoy', error);
  return (data ?? []).length > 0;
}

/**
 * Deja creada la tarea de HOY de cada estudio que va por la cola. Se puede llamar cuantas veces haga
 * falta (cron de 07:00 y cron de 10 min): la clave `estudio@día` no se repite nunca, así que un fallo al
 * encolar no pierde el día y una tarea ya hecha no vuelve a correr.
 */
export async function encolarAutomatizacionesDelDia(ahora: Date = new Date()): Promise<number> {
  const modo = modoColaAutomatizaciones();
  if (modo === 'off' && !hayProtegidos()) return 0;
  const dia = hoyEnEstudio(ahora);
  const conTarea = await estudiosConTareaDe(dia);
  // En `drenar` no se crea ninguna: solo se reabre la de hoy que haya muerto.
  const enCola = modo === 'on' || hayProtegidos()
    ? (await estudiosConAlgoActivo()).map(s => s.id).filter(id => vaPorCola(modo, id, dia)) : [];
  const ids = modo === 'drenar' ? [...new Set([...conTarea, ...enCola])] : enCola;

  let creadas = 0, fallidos = 0;
  for (const id of ids) {
    // El fallo de un estudio no deja sin encolar a los siguientes.
    try {
      // Sin tarea y con la pasada de hoy ya hecha (primer día, o vuelta a `on`): no se repite.
      if (!conTarea.has(id) && await corrioHoyEnInngest(id, dia)) continue;
      if (await encolarDia(requireSupabaseAdmin(), COLA_AUTOMATIZACIONES, `${id}@${dia}`, { studioId: id, dia })) creadas++;
    } catch (err) {
      fallidos++;
      Sentry.captureException(err, { tags: { area: 'cola' } });
    }
  }
  if (fallidos) throw new Error('cola_no_disponible');
  return creadas;
}

export const manejadorAutomatizaciones: Manejador = {
  concurrencia: CONCURRENCIA, intentos: 4, arranqueMaxMs: 30_000,
  async ejecutar(carga, paso) {
    const { studioId, dia } = carga as { studioId: string; dia: string };
    // De otro día: enviaría con fecha atrasada. Hoy tiene su propia tarea.
    if (dia !== hoyEnEstudio(new Date())) return { caducada: 1 };
    // Suspendido mientras esperaba: no se le manda nada.
    const { data, error } = await requireSupabaseAdmin().from('studios')
      .select('nombre, suspendido_en').eq('id', studioId).maybeSingle();
    if (error) lecturaFallida('estudio', error);
    if (!data || data.suspendido_en) return { omitido: 1 };
    // La hora de la PRIMERA ejecución: de ella salen los ids de envío, así que no cambia al reintentar.
    const nowISO = await paso.run('inicio', async () => new Date().toISOString());
    return procesarAutomatizacionesDeEstudio(paso, studioId, data.nombre as string, nowISO, false);
  },
};
