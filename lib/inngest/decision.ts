// Pipeline Inngest del Decision OS (DECISION-OS-ARQUITECTURA.md §6). Clona el
// patrón dispatcher→fan-out→steps idempotentes de lib/inngest/automatizaciones.ts.
// El cliente se importa desde './client' (mismo orden que ese archivo, nota OTel).
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '@/lib/utils';
import { hayProtegidos, modoColaSugerencias, vaPorCola, ticks, type Manejador } from '@/lib/cola/cola';
import { COLA_DECISION_ANALIZAR, COLA_DECISION_EJECUTAR, COLA_DECISION_MEDIR, encolarTardios, encolarYDespertar, porCola, retirado } from '@/lib/cola/producir';
import { almacenSupabase, encolarDia } from '@/lib/cola/supabase';
import { ticksPendientes } from '@/lib/inngest/valoraciones';
import { inngest, EVENTS, enviarFanOutEnLotes } from './client';
import * as Sentry from '@sentry/nextjs';
import { randomUUID } from 'node:crypto';
import { Resend } from 'resend';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { enTandas } from '@/lib/en-tandas';
import { tieneFeature, COLUMNAS_PLAN, planDeFila } from '@/lib/billing/entitlements';
import { cobrarReciboOffSession } from '@/lib/billing/stripe-cobros';
import { cobroManualDeRecibo } from '@/lib/billing/penalizacion-aprobar-reglas';
import { bloqueoCobroManualDePenalizacion } from '@/lib/billing/penalizacion-recibo-server';
import { correoAutomatizacion } from '@/lib/emails/estudio/mensajes';
import { marcaCorreoDesde } from '@/lib/emails/estudio/marca-correo';
import { appUrl, resolverMarcaEstudio } from '@/lib/emails/plantillas-server';
import { origenPublico } from '@/lib/legal-info';
import { rutaPaginaReservas } from '@/lib/enlaces-estudio';
import { CAMPANA_AUTOPILOT, enlaceDeCampana } from '@/lib/crecimiento/campanas';
import { comprobarInvitacionAlEnviar } from '@/lib/crecimiento/llenar-clases-servidor';
import { remitentePorMarca } from '../emails/remitente.ts';
import { uid } from '@/lib/utils';
import { construirSnapshot } from '@/lib/decision/snapshot-cache';
import { ejecutarAnalisis } from '@/lib/decision/motor';
import { redactar, type ItemARedactar, type ItemRedactado } from '@/lib/decision/redaccion';
import { ventanaDiasDe, medirOutcome, precioMensualDePlanRenovado, type SenalMedicion } from '@/lib/decision/outcomes';
import { resolverNivelAutonomiaPorTipo } from '@/lib/decision/confianza';
import { mensajeParaSocia, motivoDeCobro } from '@/lib/decision/mensajes-socia';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { esRecomendacionDeServicio } from '@/lib/decision/perfilado';
import { deudasVigentesDeSocias } from '@/lib/decision/deuda-vigente';
import {
  canalesSocia, efectoAlAprobar, emailConfigurado, esEfectoAprobar, FUERA_DE_LA_RECOMENDACION, puedeEscribirle,
  recibosACobrar, recibosAprobadosFuera,
} from '@/lib/decision/efecto-aprobar';
import { canalesDeSocias, esComercial, permisoComercial } from '@/lib/decision/canales-socia';
import { firmarBajaMarketing } from '@/lib/marketing/unsubscribe-token';
import {
  cobroEjecutado, detalleCobro, detalleInterrumpida, lineaActividad, pudoMoverDinero, resumirCobro,
  type IntentoCobro, type ResultadoEjecucion, type ResumenCobro,
} from '@/lib/decision/resultado-ejecucion';
import { importeIngresado, situacionRecibo } from '@/lib/billing/situacion-recibo';
import { personalizarMensajeSocia } from '@/lib/decision/personalizacion';
import { generarCodigoReactivacion, caducidadCodigoReactivacion } from '@/lib/codigos-descuento';
import {
  cierreSeguro, conReintento, controlEjecucionDe, controlMedicionDe, correoPudoSalir, detalleDeEnvio, envioIncierto, eventoInvitacion, intentoDeCobro, mensajeDePasoFallido,
  type ContadoresAnalisis, type ResultadoEnvio,
} from './decision-ids.ts';
import { enviarWhatsAppTexto } from '@/lib/whatsapp';
import { contactarWhatsAppUnaVez, almacenContactoSupabase, aprobadaAntesDelCorte, type ClienteContacto } from '@/lib/decision/reserva-contacto';
import { whatsappDelEstudio } from '@/lib/whatsapp-estudio';
import { dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { ALGORITHM_VERSION } from '@/lib/decision/version';
import { elegirMensajeDelDia, type ImpactoRealCalibracion } from '@/lib/decision/umbral';
import { aperturaAvisadaHoy } from '@/lib/opening/umbral-apertura';
import { fechaDelMensaje } from '@/lib/decision/mensaje-del-dia';
import { sesionDelEvento } from '@/lib/decision/analisis-en-curso';
import { emitirDecisionMensajeDia } from '@/lib/notifications/emit';
import {
  dbInsertDecisionSession, dbExisteDecisionSession, dbCerrarSesionInterrumpida, dbFinalizarDecisionSession, dbUpsertRecomendacion, dbTransicionarRecomendacion,
  dbListPendientes, dbUltimaEjecucionPorClave, dbListResueltas90d, dbListMemoriaRows, construirMapaMemoria, dbUpsertResumenDiario, dbUpsertHechoMemoria,
  dbInsertOutcome, dbActualizarOutcome, dbGetRecomendacion, dbGetOutcomePorRecomendacion, construirRecomendacion,
  dbLogActividadReciente, dbGetAutonomiaConfig, dbHayCampanaAutopilot, dbCountCupoAutonomasHoy, dbAprobarAutonoma, dbListMensajesRecientes, dbUpsertMensajeDia,
  dbListFeatureFlagRows, dbCalcularSeguimientoPorTipo, dbCalcularImpactoRealPorTipo,
  dbRedaccionIaActiva,
} from '@/lib/decision/db';
import { seleccionarAutonomas, yaEscritaEnEstaAusencia } from '@/lib/decision/autonomia';
import { limpiarTexto } from '@/lib/sentry-scrub';
import type { Recomendacion, EspecialistaId, TipoRecomendacion, SnapshotEstudio } from '@/lib/decision/tipos';
import type { ResultadoAnalisis } from '@/lib/decision/motor';
import type { CandidataPriorizada } from '@/lib/decision/prioridad';

const MS_DIA = 86400000;

async function nombrePropietarioDe(studioId: string): Promise<{ nombrePropietario: string; nombreEstudio: string; ownerAuthUserId: string | null }> {
  const { data: studio } = await requireSupabaseAdmin().from('studios').select('nombre, owner_auth_user_id').eq('id', studioId).single();
  return { nombrePropietario: studio?.nombre ?? 'tu estudio', nombreEstudio: studio?.nombre ?? '', ownerAuthUserId: studio?.owner_auth_user_id ?? null };
}

// ═══════════════════════════════════════════════════════════════════════════
// F1 · DISPATCHER (cron) — 14:30 UTC una sola vez al día (optimizado 2026-08-25).
// Antes corría a las 06:30 y 14:30, pero el análisis de 06:30 no tenía suficientes
// datos nuevos (solo 8h desde cierre del día anterior). A las 14:30 hay 30+ horas
// de reservas, pagos, sustituciones nuevas. Reducir a 1x/día baja el consumo sin
// perder señales reales. Desplazado del de automatizaciones (07:00) para no
// competir por la concurrency del plan free.
// ═══════════════════════════════════════════════════════════════════════════
/** Estudios con plan y sin el análisis desactivado. */
async function estudiosAAnalizar(): Promise<{ id: string }[]> {
  // `suspendido_en`: un estudio suspendido no debe seguir generando/
  // ejecutando decisiones autónomas.
  // Paginado (`fetchAllRows`), no un select suelto: PostgREST corta a 1.000
  // filas en silencio y pasado el estudio 1.001 los de fuera del corte
  // dejarían de recibir análisis, sin ningún error que lo delatara.
  const { data, error } = await fetchAllRows<{ id: string; nombre: string; plan: string; subscription_status: string | null; regimen_addons: boolean | null; addons: string[] | null }>(
    '(global)', 'studios',
    (from, to) => requireSupabaseAdmin().from('studios')
      .select(`id, nombre, ${COLUMNAS_PLAN}`).is('suspendido_en', null).order('id').range(from, to),
  );
  if (error) throw new Error('No se ha podido leer la lista de estudios del Decision OS');
  const conPlanTodos = data.filter(s => tieneFeature(planDeFila(s), 'decisiones'));
  // Founding Studio gratis (lib/billing/plan-gratis.ts) tiene el Centro de
  // Control, pero el análisis cuesta (Inngest y la redacción con IA): un
  // estudio gratis sin ninguna alumna activa medida (un alta abandonada) no
  // tiene nada que analizar y no se analiza.
  const gratisIds = conPlanTodos.filter(s => s.subscription_status === 'gratis').map(s => s.id);
  let gratisConAlumnas = new Set<string>();
  if (gratisIds.length > 0) {
    const { data: usos } = await requireSupabaseAdmin()
      .from('uso_plan_gratis').select('studio_id, alumnas_activas').in('studio_id', gratisIds).gt('alumnas_activas', 0);
    gratisConAlumnas = new Set((usos ?? []).map(u => u.studio_id as string));
  }
  const conPlan = conPlanTodos.filter(s => s.subscription_status !== 'gratis' || gratisConAlumnas.has(s.id));
  if (conPlan.length === 0) return [];

  // El flag DECISIONES es un KILL-SWITCH, no un opt-in. Antes el cron exigía
  // flag `activo=true`, pero NADA lo activa nunca (dbSetFeatureFlag no tiene
  // callers) → la lista salía vacía y el análisis diario NO corría para NINGÚN
  // estudio; solo se poblaba con "Analizar ahora" manual. Ahora se analizan
  // todos los estudios con el plan, salvo los explícitamente DESACTIVADOS con
  // un flag activo=false. Coherente con GET /api/decisiones y /analizar, que
  // solo gatean por plan.
  const ids = conPlan.map(s => s.id);
  const { data: flags } = await requireSupabaseAdmin()
    .from('decision_feature_flags').select('studio_id, activo').eq('flag', 'DECISIONES').in('studio_id', ids);
  const desactivados = new Set((flags ?? []).filter(f => f.activo === false).map(f => f.studio_id as string));
  return conPlan.filter(s => !desactivados.has(s.id)).map(s => ({ id: s.id }));
}

/** Lo de cada día de los estudios que van por la cola: analizar, medir lo pendiente y repetir invitaciones sin cerrar. */
async function encolarSugerenciasDelDia(estudioIds: string[], nowISO: string): Promise<void> {
  const admin = requireSupabaseAdmin();
  const dia = hoyEnEstudio(new Date(nowISO));
  for (const studioId of estudioIds) {
    await encolarDia(admin, COLA_DECISION_ANALIZAR, `${studioId}@${dia}`, { studioId, disparadoPor: 'CRON', nowISO });
  }
}

/**
 * La salida a FALLIDA de una ejecución muerta, repetida hasta que conste (en Inngest `onFailure` tiene sus propios
 * reintentos). No vuelve a ejecutar nada: solo actúa sobre una recomendación que sigue APROBADA.
 */
async function cerrarEjecucionesMuertas(hoy: string): Promise<void> {
  const { data, error } = await (requireSupabaseAdmin() as unknown as SupabaseClient).from('cola_tareas').select('carga')
    .eq('tipo', COLA_DECISION_EJECUTAR).eq('estado', 'muerta')
    .gte('creada_en', new Date(Date.now() - 7 * MS_DIA).toISOString()).limit(200);
  if (error) throw new Error('No se han podido leer las ejecuciones muertas');
  for (const { carga } of (data ?? []) as { carga: { studioId?: string; recomendacionId?: string } }[]) {
    if (!carga.studioId || !vaPorCola(modoColaSugerencias(), carga.studioId, hoy)) continue;
    try {
      await cerrarEjecucionInterrumpida({ data: carga });
    } catch (e) {
      Sentry.captureException(e, { tags: { area: 'cola', tipo: COLA_DECISION_EJECUTAR } });
    }
  }
}

/** Una vez al día en vez de una función dormida 3–21 días: la tarea mide si la ventana ya pasó y, si no, no hace nada. */
async function encolarPendientesDeSugerencias(): Promise<number> {
  const admin = requireSupabaseAdmin();
  const hoy = hoyEnEstudio(new Date());
  const almacen = almacenSupabase(admin);
  await cerrarEjecucionesMuertas(hoy);
  const { data: medir, error } = await fetchAllRows<{ studio_id: string; recomendacion_id: string }>(
    '(global)', 'recomendacion_outcomes',
    (from, to) => admin.from('recomendacion_outcomes').select('studio_id, recomendacion_id')
      .eq('evento', 'EJECUTADA').is('medido_en', null).order('id').range(from, to),
  );
  if (error) throw new Error('No se han podido leer las mediciones pendientes');
  const { data: sinCerrar, error: errorInvitaciones } = await admin.from('recomendaciones').select('id, studio_id')
    .eq('tipo', 'INVITAR_A_CLASE').eq('estado', 'APROBADA')
    .lt('resuelto_en', new Date(Date.now() - 3_600_000).toISOString()).order('resuelto_en').limit(200);
  if (errorInvitaciones) throw new Error('No se han podido leer las invitaciones sin cerrar');
  let n = 0;
  for (const f of medir) {
    if (!vaPorCola(modoColaSugerencias(), f.studio_id, hoy)) continue;
    await almacen.encolar(COLA_DECISION_MEDIR, f.recomendacion_id, { studioId: f.studio_id, recomendacionId: f.recomendacion_id });
    n++;
  }
  for (const f of (sinCerrar ?? []) as { id: string; studio_id: string }[]) {
    if (!vaPorCola(modoColaSugerencias(), f.studio_id, hoy)) continue;
    await almacen.encolar(COLA_DECISION_EJECUTAR, f.id, { studioId: f.studio_id, recomendacionId: f.id, efecto: 'ENVIAR_EMAIL' });
    n++;
  }
  return n;
}

export const decisionDispatcher = inngest.createFunction(
  { id: 'decision-dispatcher', triggers: [{ cron: '30 14 * * *' }] },
  async ({ step }) => {
    // La hora va DENTRO del step de la lista, no en uno propio: cada step es una
    // ejecución de Inngest, y el valor sigue siendo el mismo en los replays porque
    // sale de un step igualmente. Id nuevo a propósito: el step devuelve otra forma
    // ({ nowISO, estudios }), y con el id viejo una ejecución a medias durante un
    // despliegue recuperaría el array guardado y el fan-out fallaría para todos.
    const { nowISO, estudios, enCola } = await step.run('list-estudios-con-hora', async (): Promise<{ nowISO: string; estudios: { id: string }[]; enCola?: number }> => {
      const nowISO = new Date().toISOString();
      const todos = await estudiosAAnalizar();
      // Los que van por la cola no salen de este paso: de ellos, solo cuántos.
      const estudios = todos.filter(e => !porCola(modoColaSugerencias(), e.id));
      return { nowISO, estudios, enCola: todos.length - estudios.length };
    });

    const porInngest = (studioId: string) => !porCola(modoColaSugerencias(), studioId);
    await enviarFanOutEnLotes(step, 'fan-out-estudios', EVENTS.DECISION_ANALYZE, estudios, (e: { id: string }) => ({ studioId: e.id, disparadoPor: 'CRON' as const, nowISO }), e => porInngest(e.id));

    // Llenar clases: una invitación creada cuyo aviso al ejecutor no llegó a salir se
    // quedaría APROBADA para siempre. El ejecutor vuelve a comprobarlo todo, y si la
    // clase ya ha pasado la cierra sin enviar nada. Solo ids.
    // Id nuevo: devuelve también el estudio, para poder filtrar fuera del paso.
    const sinCerrar = await step.run('invitaciones-por-cerrar', async () => {
      const { data, error } = await requireSupabaseAdmin().from('recomendaciones').select('id, studio_id')
        .eq('tipo', 'INVITAR_A_CLASE').eq('estado', 'APROBADA')
        .lt('resuelto_en', new Date(Date.now() - 3_600_000).toISOString()).order('resuelto_en').limit(200);
      if (error) throw new Error('No se han podido leer las invitaciones sin cerrar');
      return (data ?? []).map(r => ({ id: r.id as string, studioId: r.studio_id as string })).filter(r => porInngest(r.studioId));
    });
    const reavisar = sinCerrar.filter(r => porInngest(r.studioId)).map(r => r.id);
    if (reavisar.length > 0) await step.sendEvent('reavisar-invitaciones', reavisar.map(eventoInvitacion));

    // Después de lo de Inngest: si la cola falla, los demás estudios ya están en marcha.
    if (modoColaSugerencias() !== 'off' || hayProtegidos()) {
      const tareas = await step.run('encolar-sugerencias', async () => {
        try {
          let n = 0;
          if (enCola) {
            const ids = (await estudiosAAnalizar()).map(e => e.id).filter(id => porCola(modoColaSugerencias(), id));
            // El reparto cambió a mitad (redespliegue): alguno se quedaría sin análisis. Que se vea.
            if (ids.length < enCola) throw new Error('cola_no_disponible');
            await encolarSugerenciasDelDia(ids, nowISO);
            n += ids.length;
          }
          if (modoColaSugerencias() === 'on' || hayProtegidos()) n += await encolarPendientesDeSugerencias();
          return n + await ticksPendientes(requireSupabaseAdmin());
        } catch (e) {
          Sentry.captureException(e, { tags: { area: 'cola', tipo: COLA_DECISION_ANALIZAR } });
          throw new Error('cola_no_disponible');
        }
      });
      if (tareas > 0) await step.sendEvent('despertar-cola', ticks(1));
    }

    const tardios = estudios.map(e => e.id).filter(id => !porInngest(id));
    if (tardios.length || reavisar.length < sinCerrar.length) {
      await encolarTardios(step, async () => {
        await encolarSugerenciasDelDia(tardios, new Date().toISOString());
        await encolarPendientesDeSugerencias();
      });
    }

    return { estudios: estudios.length + (enCola ?? 0), ejecutadoEn: nowISO };
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// F2 · ANALIZAR ESTUDIO — un run por estudio. concurrency 3 (comparte el
// límite de cuenta del plan free con automatizaciones, Arquitectura §11).
// ═══════════════════════════════════════════════════════════════════════════
/**
 * El `onFailure` del análisis: agotó sus reintentos y su sesión se quedaba
 * abierta (sin `finalizado_en`), así que la pantalla habría seguido diciendo
 * «Analizando…» hasta que pasaran los 10 min de la ventana. Se cierra como
 * FALLIDA: por su id si el evento lo trae (los de «Analizar ahora»), y por el
 * instante con el que se creó (`nowISO`: la del cron la crea el propio análisis
 * con él). Solo toca una sesión ABIERTA de ese estudio.
 *
 * Lo que llega es el `inngest/function.failed` con el evento original en
 * `data.event`; se lee también `data` a secas, como en `cerrarEjecucionInterrumpida`.
 */
async function cerrarAnalisisInterrumpido(evento: unknown): Promise<void> {
  const e = evento as { data?: { event?: { data?: unknown } } } | undefined;
  const datos = (e?.data?.event?.data ?? e?.data) as { studioId?: unknown; nowISO?: unknown } | undefined;
  const studioId = typeof datos?.studioId === 'string' ? datos.studioId : null;
  if (!studioId) {
    console.error('[decision-analizar-estudio:onFailure] sin el estudio', JSON.stringify(evento));
    return;
  }
  const sesion = sesionDelEvento(datos);
  const nowISO = typeof datos?.nowISO === 'string' ? datos.nowISO : null;
  const motivo = 'El análisis no terminó tras sus reintentos';
  if (sesion) await dbCerrarSesionInterrumpida(studioId, { id: sesion }, motivo);
  // También por el instante: si la del evento no existía, el análisis creó otra con él.
  if (nowISO) await dbCerrarSesionInterrumpida(studioId, { iniciadoEn: nowISO }, motivo);
}

/**
 * Ejecuta `fn` y, si lanza, manda el error de verdad a Sentry (que lo limpia) y
 * lanza hacia Inngest uno de mensaje FIJO con ids: Inngest guarda los errores de
 * los pasos, y el de una consulta o un proveedor puede llevar datos de clientas.
 */
async function conErrorSeguro<T>(paso: string, ids: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'decision-os', paso }, extra: ids });
    throw new Error(mensajeDePasoFallido(paso, ids));
  }
}

/**
 * Las lecturas del análisis y el motor puro (`ejecutarAnalisis`). Todo vive y
 * muere dentro del paso que la llama: el snapshot, la memoria y las recomendaciones
 * llevan datos de clientas y no pueden salir de un `step.run` (Inngest los guardaría).
 */
async function leerYAnalizar(studioId: string, now: Date) {
  const [snapshot, memoriaRows, pendientesActuales, resueltas90d, propietario, flagsRows, sociasExcluidasDePerfilado, conIA] = await Promise.all([
    construirSnapshot(studioId, now),
    dbListMemoriaRows(studioId),
    dbListPendientes(studioId),
    dbListResueltas90d(studioId, now),
    nombrePropietarioDe(studioId),
    dbListFeatureFlagRows(studioId),
    // Oposición y limitación, por la ficha o por solicitud. Si no se puede leer, lanza: no se analiza.
    leerSinMarketing(requireSupabaseAdmin(), studioId).then(sin => [...sin]),
    // Interruptor «Redactar con IA» del estudio (lib/decision/redaccion-ia.ts).
    dbRedaccionIaActiva(studioId),
  ]);
  const memoria = construirMapaMemoria(memoriaRows);
  // DECISIONES es el kill-switch de estudio entero (ya filtrado en el dispatcher):
  // el motor solo necesita los flags POR ESPECIALISTA.
  const flagsEspecialistas = new Map(
    flagsRows.filter(f => f.flag !== 'DECISIONES').map(f => [f.flag as EspecialistaId, f.activo]),
  );
  const resultado = ejecutarAnalisis({
    snapshot, memoria, pendientesActuales, resueltas90d, nombrePropietario: propietario.nombrePropietario,
    ventanaMientrasDormiasDesde: new Date(now.getTime() - 17 * 3600000), // ~21:00 del día anterior
    now,
    flagsEspecialistas,
    sociasExcluidasDePerfilado,
  });
  return { snapshot, resultado, nombrePropietario: propietario.nombrePropietario, nombreEstudio: propietario.nombreEstudio, conIA, sinPerfilado: new Set(sociasExcluidasDePerfilado) };
}

/**
 * El Umbral (0/decision_mensaje_dia): de todas las candidatas de hoy, como mucho
 * UNA se convierte en el mensaje del día. Las que el piloto automático acaba de
 * aprobar (`idsAutonomas`: ids de recomendaciones) no compiten; una que intentó y
 * la RPC paró por el tope NO la hace nadie, así que sí compite. Las candidatas se
 * recalculan aquí (el motor es puro y el snapshot va en caché) en vez de pasarlas
 * de un paso a otro: llevan nombres y Inngest los guardaría. Todo lo que cruza por
 * la base de datos va por id / dedupe_key, y el título y el motivo del aviso son los
 * que quedaron persistidos (ya redactados).
 */
async function elegirYGuardarMensajeDelDia(
  studioId: string, now: Date, idsAutonomas: readonly string[], analisis: { snapshot: SnapshotEstudio; resultado: ResultadoAnalisis },
): Promise<void> {
  const { snapshot, resultado } = analisis;
  const admin = requireSupabaseAdmin();
  // El día del mensaje en Madrid, el mismo con el que lo busca la pantalla.
  const fecha = fechaDelMensaje(now);
  // dedupe_key de las que el piloto aprobó: la fila conserva su id, no el `uid()` de la candidata.
  const dedupeKeysAutoResueltas = new Set<string>();
  if (idsAutonomas.length > 0) {
    const { data, error } = await admin.from('recomendaciones').select('dedupe_key').in('id', [...idsAutonomas]).eq('studio_id', studioId);
    if (error) throw new Error(`No se han podido leer las recomendaciones aprobadas del estudio ${studioId} (${error.code ?? 'sin código'})`);
    for (const f of data ?? []) if (typeof f.dedupe_key === 'string') dedupeKeysAutoResueltas.add(f.dedupe_key);
  }
  const historialReciente = (await dbListMensajesRecientes(studioId, now, 5))
    .map(m => ({ dedupeKey: m.dedupeKey, motivoMotor: m.motivoMotor }));
  // Fase 2 del Umbral: calibra las puertas de urgencia/impacto por tipo con el
  // historial real de seguimiento de ESTE estudio (90d).
  const tasasPorTipo = new Map(
    (await dbCalcularSeguimientoPorTipo(studioId, now)).map(t => [t.tipo, { total: t.total, seguidas: t.seguidas }])
  );
  // Fase 3 del Umbral (Pilar 3 de "Tentare 2030"): refina la puerta de impacto con
  // € realmente medidos, cuando hay evidencia suficiente.
  const impactoRealPorTipo = new Map<TipoRecomendacion, ImpactoRealCalibracion>(
    (await dbCalcularImpactoRealPorTipo(studioId, now)).map(t => [
      t.tipo, { nMedido: t.nMedido, promedioReal: t.promedioReal, promedioEstimadoOriginal: t.promedioEstimadoOriginal },
    ])
  );

  const veredicto = elegirMensajeDelDia(
    resultado.candidatasFinales, snapshot.contexto, historialReciente, dedupeKeysAutoResueltas, tasasPorTipo, impactoRealPorTipo,
    // Si la lectura falla, habla el Umbral: mejor un push de más que dejar
    // sin mensaje el cierre entero del análisis.
    { aperturaAvisadaHoy: await aperturaAvisadaHoy(admin, studioId, now).catch(() => false) },
  );

  if (veredicto.tipo === 'SILENCIO') {
    await dbUpsertMensajeDia({
      studioId, fecha, tipo: 'SILENCIO', recomendacionId: null, dedupeKey: null,
      motivoMotor: null, motivoSilencio: veredicto.motivo, enviadoEn: null,
    });
    return;
  }

  // El id de la FILA persistida (la pantalla encuentra por él la recomendación de
  // su mensaje) y su texto YA REDACTADO, el mismo que ve la propietaria en la app.
  // Sin fila (no se pudo escribir), el mensaje se guarda sin id y con el texto del motor.
  const { data: fila, error: errFila } = await admin.from('recomendaciones').select('id, titulo, motivo')
    .eq('studio_id', studioId).eq('dedupe_key', veredicto.candidata.dedupeKey).in('estado', ['PENDIENTE', 'APROBADA']).maybeSingle();
  if (errFila) throw new Error(`No se ha podido leer la recomendación del mensaje del día del estudio ${studioId} (${errFila.code ?? 'sin código'})`);
  const titulo = fila?.titulo ?? veredicto.candidata.tituloMotor;
  const motivo = fila?.motivo ?? veredicto.candidata.motivoMotor;

  await dbUpsertMensajeDia({
    studioId, fecha, tipo: 'MENSAJE', recomendacionId: fila?.id ?? null,
    dedupeKey: veredicto.candidata.dedupeKey, motivoMotor: veredicto.candidata.motivoMotor,
    motivoSilencio: null, enviadoEn: now.toISOString(),
  });
  await emitirDecisionMensajeDia(admin, {
    studioId, fecha, titulo, motivo,
    // Identifica el ASUNTO, no el mensaje de hoy: si mañana vuelve a ganar
    // lo mismo, la fila de hoy se archiva en vez de acumularse.
    asuntoKey: veredicto.candidata.dedupeKey,
  });
}

export const analizarEstudio = inngest.createFunction(
  {
    id: 'decision-analizar-estudio', triggers: [{ event: EVENTS.DECISION_ANALYZE }], concurrency: { limit: 3 }, retries: 3,
    onFailure: async ({ event }) => { await cerrarAnalisisInterrumpido(event); },
  },
  async (ctx) => {
    const { event, step } = ctx;
    const { studioId, disparadoPor, nowISO } = event.data as { studioId: string; disparadoPor: 'CRON' | 'MANUAL' | 'REACTIVO'; nowISO: string };
    if (retirado(ctx, studioId)) {
      const data = event.data as Record<string, unknown> & { studioId: string; sessionId?: string };
      await step.run('traspasar-a-cola', async () => {
        await encolarYDespertar(requireSupabaseAdmin(), COLA_DECISION_ANALIZAR, [{ clave: data.sessionId ?? `${studioId}:${nowISO}`, carga: data }]);
        return null;
      });
      return { traspasada: 1 };
    }
    const now = new Date(nowISO);

    // «Analizar ahora» crea la sesión antes de enviar el evento y manda su id
    // (app/api/decisiones/analizar): se reutiliza, y así la pantalla sabe desde
    // el 202 que el análisis está en marcha. Si no viene (el cron, o un evento
    // enviado antes de este cambio) o no es de este estudio, se crea aquí como
    // siempre. El id que devuelve el step queda memorizado: idempotente en replay.
    const sesionPedida = sesionDelEvento(event.data);
    const sessionId = await step.run('crear-sesion', () => conErrorSeguro('crear-sesion', { studioId }, async () => {
      if (sesionPedida && await dbExisteDecisionSession(sesionPedida, studioId)) return sesionPedida;
      return dbInsertDecisionSession({ studioId, disparadoPor, algorithmVersion: ALGORITHM_VERSION, iniciadoEn: nowISO });
    }));

    // Lecturas, motor, redacción, persistencia y expiraciones en UN paso, y de él
    // solo salen contadores y el id del resumen. Inngest (EE. UU.) guarda lo que
    // devuelve cada paso: el snapshot, las recomendaciones y los textos redactados
    // llevan nombres de clientas y se quedan dentro. Id nuevo a propósito: los
    // pasos de antes (`lecturas-min`, `redactar`, `persistir-recomendaciones-lote`,
    // `expirar-lote`) devolvían esos datos, y una ejecución a medias durante el
    // despliegue los recalcula. Reintentar no duplica nada: cada recomendación es
    // un upsert por dedupeKey, la expiración solo mueve PENDIENTE, y el resumen y
    // la memoria son upserts.
    const analisis: ContadoresAnalisis = await step.run('analizar-y-persistir', () =>
      conErrorSeguro('analizar-y-persistir', { studioId, sessionId }, async () => {
        const { snapshot, resultado, nombrePropietario, nombreEstudio, conIA, sinPerfilado } = await leerYAnalizar(studioId, now);

        // Candidatas → Recomendacion con id + contexto de sesión (ID de negocio,
        // fuera del núcleo puro — Fase A no genera ids).
        const nowISOStr = now.toISOString();
        const recomendaciones: Recomendacion[] = resultado.candidatasFinales.map((c: CandidataPriorizada) =>
          construirRecomendacion(c, {
            id: uid(), studioId, decisionSessionId: sessionId, algorithmVersion: ALGORITHM_VERSION,
            nivelAutonomia: resolverNivelAutonomiaPorTipo(c.tipo, c.confianza),
            expiraEn: new Date(now.getTime() + c.expiraEnDias * MS_DIA).toISOString(),
            creadoEn: nowISOStr,
          })
        );

        // Redacción: lote único con las ≤10 de mayor score (Especialistas §8.3).
        const fallbackPorId = new Map<string, ItemRedactado>(recomendaciones.map(r => [r.id, { titulo: r.titulo, motivo: r.motivo }]));
        // Lo que queda de quien se opuso son avisos de servicio: con su texto del motor, sin mandarlo a la IA.
        const paraRedactar: ItemARedactar[] = recomendaciones
          .filter(r => !r.socioId || !sinPerfilado.has(r.socioId))
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map(r => ({ id: r.id, especialista: r.especialista, tipo: r.tipo, datosUsados: r.datosUsados }));
        const redaccion = await redactar({ nombrePropietario, nombreEstudio, saludoBase: resultado.resumenDiario.saludo, items: paraRedactar, conIA }, fallbackPorId);
        const redaccionPorId = new Map(redaccion.items.map(it => [it.id, it]));
        const recomendacionesRedactadas = recomendaciones.map(r => {
          const texto = redaccionPorId.get(r.id);
          return texto ? { ...r, titulo: texto.titulo, motivo: texto.motivo } : r;
        });

        // Si este paso agota el tiempo o cae a medias, el reintento repite la llamada a
        // la IA (coste, no efectos: los upserts de db.ts son idempotentes) y los upserts
        // tragan sus errores (`reportError`, devuelven null): un fallo de escritura no
        // aborta el paso, queda en Sentry. Persistencia: cada recomendación es
        // idempotente por dedupeKey. En tandas:
        // un `Promise.all` sin cota abría dos consultas por recomendación a la vez y,
        // con varios estudios en paralelo, agotaba el pool de PostgREST
        // (Sentry JAVASCRIPT-NEXTJS-4G/4H, PGRST003). Las siguientes etapas (mensaje
        // del día, piloto automático) buscan la fila por su dedupe_key.
        if (recomendacionesRedactadas.length > 0) {
          await enTandas(recomendacionesRedactadas, 5, r => dbUpsertRecomendacion(r));
        }

        // Lote de expiraciones.
        if (resultado.expiraciones.length > 0) {
          await enTandas(resultado.expiraciones, 5, exp =>
            dbTransicionarRecomendacion(exp.id, studioId, 'PENDIENTE', 'EXPIRADA')
          );
        }

        // El resumen (upsert): el saludo redactado solo existe aquí, así que se escribe
        // aquí; su id es lo que usa el cierre de la sesión. La memoria NO se escribe
        // aquí: el mensaje del día recalcula el motor después de este paso y un hecho
        // nuevo (un veto) cambiaría sus candidatas; va tras elegirlo, como antes.
        const resumenDiarioId = await dbUpsertResumenDiario({ ...resultado.resumenDiario, studioId, saludo: redaccion.saludo });

        return {
          recomendaciones: recomendacionesRedactadas.length,
          prioridades: resultado.prioridadesHome.length,
          candidatasGeneradas: resultado.estadisticas.nCandidatasGeneradas,
          candidatasDescartadas: resultado.estadisticas.nCandidatasDescartadas,
          recomendacionesPersistidas: resultado.estadisticas.nRecomendacionesPersistidas,
          socios: snapshot.socios.length,
          sesiones: snapshot.sesiones.length,
          recibosPendientes: snapshot.recibos.filter(r => r.estado === 'PENDIENTE').length,
          resumenDiarioId,
        };
      })
    );

    // ── Piloto automático (0047) ──────────────────────────────────────────────
    // Si el estudio lo activó, las recomendaciones PENDIENTE de ALTA confianza +
    // autonomía ≥2 cuyo tipo esté en su allowlist se APRUEBAN y ejecutan solas,
    // hasta el tope diario. La ejecución reutiliza F3 (DECISION_APPROVED); quedan
    // marcadas con resuelto_por='AUTONOMIA' y con traza en el feed de actividad.
    const { ids: autonomas, maxDiario, diasEntreMensajes } = await step.run('seleccionar-autonomas', () => conErrorSeguro('seleccionar-autonomas', { studioId }, async () => {
      const config = await dbGetAutonomiaConfig(studioId);
      if (!config.activa) return { ids: [] as { id: string }[], maxDiario: config.maxDiario, diasEntreMensajes: config.diasEntreMensajes };
      const yaHoy = await dbCountCupoAutonomasHoy(studioId, now);
      // Se releen las PENDIENTE reales (estado + id ya persistidos), no el objeto en memoria.
      const pendientes = await dbListPendientes(studioId);
      // Lo que le escribiría a una socia por la que ahora no hay por dónde (sin
      // email, sin haber aceptado recibir ofertas, correo roto) no se aprueba
      // solo: se queda para la propietaria con su «Hecho», como lo vería ella, en
      // vez de acabar FALLIDA y contar como no seguida para el Umbral.
      const canales = await canalesDeSocias(studioId, pendientes);
      const sinPorDonde = (r: Recomendacion) => {
        const c = canales(r);
        // Sin poder leer su permiso (`undefined` en una que le escribe), una oferta
        // tampoco se aprueba sola: el ejecutor la frenaría y acabaría FALLIDA.
        if (!c) return (r.accion.tipo === 'ENVIAR_EMAIL' || r.accion.tipo === 'CONTACTO_MANUAL') && !!r.socioId && esComercial(r);
        return efectoAlAprobar(r, c) === 'MARCAR';
      };
      // Una vez por ausencia: tras el cooldown vuelve a proponerse, pero ya no sale sola.
      const deAusencia = pendientes.filter(r => 'diasSinVenir' in r.datosUsados).map(r => r.dedupeKey);
      const ejecutadas = await dbUltimaEjecucionPorClave(studioId, deAusencia);
      const aprobables = pendientes.filter(r => !sinPorDonde(r) && !yaEscritaEnEstaAusencia(r, ejecutadas, now));
      return { ids: seleccionarAutonomas(aprobables, config, yaHoy).map(r => ({ id: r.id })), maxDiario: config.maxDiario, diasEntreMensajes: config.diasEntreMensajes };
    }));

    // Batch autonomías en un solo evento en lugar de N llamadas individuales.
    // Con 200 estudios × 2-3 autonomías/día, esto es 400-600 → 200 eventos.
    //
    // 52ª pasada de auditoría, H2: el cupo ya se estimó arriba con
    // dbCountCupoAutonomasHoy (para priorizar/ordenar cuántas intentar), pero la
    // SEGURIDAD de no superar `maxDiario` no depende de ese conteo — cada
    // aprobación recuenta en caliente dentro de `aprobar_recomendacion_autonoma`
    // (advisory lock por estudio+día), así que una invocación solapada nunca
    // puede colarse por encima del tope real, aunque su propia estimación de
    // cupo estuviera desfasada.
    const autonomasAprobadas: string[] = [];
    for (const a of autonomas) {
      const aprobada = await step.run(`autonomia-aprobar-${a.id}`, () =>
        conErrorSeguro('autonomia-aprobar', { studioId, recomendacionId: a.id }, () => dbAprobarAutonoma(a.id, studioId, maxDiario, diasEntreMensajes))
      );
      // Solo se emite el evento de ejecución si la aprobación realmente ocurrió
      // (evita ejecutar dos veces ante un replay del handler, o colarse por
      // encima del tope si el conteo estimado ya estaba desfasado).
      if (aprobada.ok) {
        autonomasAprobadas.push(a.id);
      }
    }
    // Enviar todas las aprobadas en UN evento en lugar de N eventos separados
    if (autonomasAprobadas.length > 0) {
      await step.sendEvent('autonomias-aprobadas-batch', autonomasAprobadas.map(id => ({
        name: EVENTS.DECISION_APPROVED,
        data: { recomendacionId: id }
      })));
    }

    // El mensaje del día se elige DESPUÉS de las aprobaciones del piloto: la puerta 2
    // del Umbral excluye lo que ya aprobó, y esas aprobaciones son un paso cada una
    // (memorizadas, con su evento después) para que un reintento no pierda ninguna.
    // Por eso no puede ir dentro de `analizar-y-persistir`. Recalcula las candidatas
    // (el motor es puro y el snapshot va en caché; llevan nombres y no pueden pasar de
    // un paso a otro), con las mismas entradas: la memoria no se toca hasta después de
    // elegirlo, y las expiraciones (sin `resuelto_en`) no entran en `resueltas90d`.
    // El mensaje del día es un upsert por estudio y fecha y su aviso deduplica por lo
    // mismo; la memoria es un upsert. Repetir el paso no tiene efecto.
    await step.run('mensaje-del-dia', () =>
      conErrorSeguro('mensaje-del-dia', { studioId, sessionId }, async () => {
        const calculo = await leerYAnalizar(studioId, now);
        await elegirYGuardarMensajeDelDia(studioId, now, autonomasAprobadas, calculo);
        if (calculo.resultado.nuevosHechosMemoria.length > 0) {
          await enTandas(calculo.resultado.nuevosHechosMemoria, 5, h => dbUpsertHechoMemoria(h));
        }
      })
    );

    // El cierre solo cierra la sesión con los contadores del análisis: ni motor ni snapshot.
    await step.run('cerrar-sesion', () =>
      conErrorSeguro('cerrar-sesion', { studioId, sessionId }, () =>
        dbFinalizarDecisionSession(sessionId, {
          finalizadoEn: new Date().toISOString(),
          snapshotStats: { socios: analisis.socios, sesiones: analisis.sesiones, recibosPendientes: analisis.recibosPendientes },
          nCandidatasGeneradas: analisis.candidatasGeneradas,
          nCandidatasDescartadas: analisis.candidatasDescartadas,
          nRecomendacionesPersistidas: analisis.recomendacionesPersistidas,
          resumenDiarioId: analisis.resumenDiarioId, errores: null, estado: 'COMPLETADA',
        })
      )
    );

    return { studioId, sessionId, recomendaciones: analisis.recomendaciones, prioridades: analisis.prioridades };
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// F3 · EJECUTAR RECOMENDACIÓN — al aprobar, un step por recibo cuando el lote
// tiene varios (Arquitectura §6 F3).
// ═══════════════════════════════════════════════════════════════════════════
// Next-best-offer: crea un código de descuento REAL y canjeable para la socia
// (antes el `descuentoPct` era solo texto en el email: prometíamos algo que el
// sistema no sabía canjear). Determinista por recomendación → reintentar el envío
// no crea códigos nuevos. Un solo uso y caduca en 30 días del estudio
// (`caducidadCodigoReactivacion`).

async function crearCodigoReactivacion(r: Recomendacion): Promise<string | null> {
  const pct = typeof r.datosUsados.descuentoPct === 'number' ? r.datosUsados.descuentoPct : 0;
  if (pct <= 0) return null;

  const codigo = generarCodigoReactivacion(r.id);
  const admin = requireSupabaseAdmin();

  // Idempotencia: si ya existe ese código en el estudio, se reutiliza.
  const { data: existente } = await admin
    .from('codigos_descuento').select('id').eq('studio_id', r.studioId).eq('codigo', codigo).maybeSingle();
  if (existente) return codigo;

  const nombre = typeof r.datosUsados.nombre === 'string' ? r.datosUsados.nombre : 'socia';
  const expira = caducidadCodigoReactivacion();
  const { error } = await admin.from('codigos_descuento').insert({
    id: uid(), studio_id: r.studioId, codigo,
    descripcion: `Reactivación de ${nombre} (Rendimiento)`,
    tipo: 'PORCENTAJE', valor: pct, usos: 0, usos_max: 1,
    expira, activo: true, creado_en: new Date().toISOString(),
  });
  if (error) return null; // sin código el mensaje sigue siendo correcto (sin prometerlo)
  return codigo;
}

/** Los avisos de servicio ni preguntan. El resto no sale con oposición, ni sin poder comprobarla. */
async function vetoDeMarketing(r: Recomendacion, socioId: string): Promise<'OPOSICION' | 'OPOSICION_SIN_COMPROBAR' | null> {
  if (esRecomendacionDeServicio(r)) return null;
  try {
    return (await leerSinMarketing(requireSupabaseAdmin(), r.studioId, socioId)).has(socioId) ? 'OPOSICION' : null;
  } catch {
    return 'OPOSICION_SIN_COMPROBAR';
  }
}

/** El aviso de servicio de quien se opuso sale con su texto fijo: sus datos no van a la IA. Sin saberlo, tampoco. */
async function admiteIA(r: Recomendacion, socioId: string): Promise<boolean> {
  // Lo que no es de servicio ya pasó `vetoDeMarketing`.
  if (!esRecomendacionDeServicio(r)) return true;
  try {
    return !(await leerSinMarketing(requireSupabaseAdmin(), r.studioId, socioId)).has(socioId);
  } catch {
    return false;
  }
}

// El `titulo`/`motivo` de una recomendación está redactado para el PROPIETARIO
// ("¿Le ofrecemos una vuelta con descuento a Marta?"). Enviárselo tal cual a la
// socia era un fallo real —y el piloto automático lo mandaría solo—, así que aquí
// SIEMPRE se manda el mensaje orientado a ella (mensajeParaSocia), reescrito con
// IA para que suene personal (falla-suave al determinista).
async function ejecutarEnvioEmail(r: Recomendacion): Promise<ResultadoEnvio> {
  if (!r.socioId) return { ok: false, codigo: 'EMAIL_SIN_CLIENTE' };
  // La marca sale de `resolverMarcaEstudio`, no de un `select` a mano: el color
  // de `studios.color_primario` es un índigo de alta (lib/emails/color-marca.ts)
  // y de paso trae el Reply-To del estudio.
  // La ficha, acotada a SU estudio: con service-role no hay RLS que lo haga, y
  // el `socio_id` de la fila no es de fiar por sí solo (la FK a socios es global).
  const [{ data: socio }, studio, conIA] = await Promise.all([
    requireSupabaseAdmin().from('socios').select('nombre, email, consentimiento_marketing_texto').eq('id', r.socioId).eq('studio_id', r.studioId).maybeSingle(),
    resolverMarcaEstudio(r.studioId),
    dbRedaccionIaActiva(r.studioId),
  ]);
  if (!socio) return { ok: false, codigo: 'EMAIL_SIN_FICHA' };
  const veto = await vetoDeMarketing(r, r.socioId);
  if (veto) return { ok: false, codigo: veto };
  if (!socio.email) return { ok: false, codigo: 'EMAIL_SIN_DIRECCION' };

  const estudioNombre = studio.nombre ?? '';

  // Sin mensaje para la socia NO se envía nada: antes caía al texto del
  // propietario, que es justo lo que no debe recibir.
  const previo = mensajeParaSocia(r.tipo, r.datosUsados, estudioNombre);
  if (!previo) return { ok: false, codigo: 'EMAIL_SIN_MENSAJE' };

  const apiKey = process.env.RESEND_API_KEY;
  if (!emailConfigurado(apiKey)) return { ok: false, codigo: 'EMAIL_NO_CONFIGURADO' };

  // Una oferta solo a quien ha aceptado recibirlas, y nunca a un correo roto
  // (`canalesSocia`, lo mismo que dijo el botón y que mira el piloto antes de
  // aprobarla). Se mira ANTES de crear el código: si no, quedaría un descuento
  // canjeable que nadie ha recibido.
  const permiso = previo.comercial
    ? (await permisoComercial(r.studioId, [{ id: r.socioId, email: socio.email, consentimiento_marketing_texto: socio.consentimiento_marketing_texto }])).get(r.socioId)
    : undefined;
  const correoRoto = permiso?.correoRoto ?? false;
  const canales = canalesSocia({
    accion: r.accion, socia: socio, whatsappConectado: false, emailConfigurado: true,
    comercial: previo.comercial, consentimientoVigente: permiso?.consentimientoVigente ?? false, correoRoto,
  });
  if (!canales.email) {
    return { ok: false, codigo: 'NO_LLEGA', noLlega: { sinPermisoOfertas: canales.sinPermisoOfertas === true, tieneEmail: true, porWhatsapp: false, correoRoto } };
  }

  // Llenar clases: entre que la propietaria pulsó «Invitar» y ahora la clase ha
  // podido llenarse, cancelarse o cambiar de hora, y la clienta reservar o retirar
  // su permiso. Se vuelve a leer TODO aquí, lo último antes de redactar y enviar.
  // El mensaje sale con la clase de ahora y sin pasar por la IA: el mismo texto en
  // cada reintento, que es lo que pide la clave de idempotencia de Resend.
  const invitacion = r.tipo === 'INVITAR_A_CLASE'
    ? await comprobarInvitacionAlEnviar({ studioId: r.studioId, sesionId: r.sesionId ?? '', socioId: r.socioId, nombreSocia: socio.nombre, recomendacionId: r.id, ahora: new Date() })
    : null;
  if (invitacion && invitacion.motivo !== null) return { ok: false, codigo: 'INVITACION_NO_SALE', motivoInvitacion: invitacion.motivo };

  // Next-best-offer: si la recomendación lleva descuento, se crea el código real
  // ANTES de redactar, para que el mensaje lo incluya y sea canjeable en el POS.
  const codigoDescuento = r.tipo === 'ENVIAR_REACTIVACION' ? await crearCodigoReactivacion(r) : null;
  const datos = invitacion?.datos ?? (codigoDescuento ? { ...r.datosUsados, codigoDescuento } : r.datosUsados);
  const base = mensajeParaSocia(r.tipo, datos, estudioNombre) ?? previo;

  const resend = new Resend(apiKey);
  const mensaje = await personalizarMensajeSocia(base, {
    nombreEstudio: estudioNombre, tipo: r.tipo, datosUsados: datos,
    // El código debe sobrevivir intacto a la reescritura de la IA.
    literalesObligatorios: codigoDescuento ? [codigoDescuento] : [],
    conIA: conIA && !invitacion && await admiteIA(r, r.socioId),
  });

  const accion = base.comercial ? await botonReservar(r.studioId, studio.slug, invitacion ? r.sesionId : null) : null;
  const html = correoAutomatizacion({
    socioNombre: socio.nombre, titulo: mensaje.asunto, mensaje: mensaje.cuerpo,
    marca: marcaCorreoDesde(studio, estudioNombre || 'Tu estudio'),
    // LSSI: toda comunicación comercial lleva enlace de baja.
    ...(base.comercial ? { unsubscribeUrl: enlaceBajaOfertas(r.studioId, r.socioId) } : {}),
    ...(accion ? { accion } : {}),
  });
  const { error } = await resend.emails.send(
    {
      from: remitentePorMarca(estudioNombre || 'Tentare'), to: [socio.email], subject: mensaje.asunto, html,
      // Si la socia contesta, le contesta a SU estudio y no al buzón de la plataforma.
      ...(studio.replyTo ? { replyTo: studio.replyTo } : {}),
    },
    { idempotencyKey: r.id }
  );
  if (error) return rechazoDelProveedor(r, error);
  // El código va en el detalle (`detalleDeEnvio`) para que quede visible en el feed
  // "Actividad" de Rendimiento: el propietario tiene que poder ver qué se
  // prometió. Se reconstruye con el id de la recomendación (es determinista).
  return { ok: true, codigo: 'EMAIL_ENVIADO', conCodigoDescuento: !!codigoDescuento };
}

/**
 * Resend no ha aceptado el envío, o no se sabe (`correoPudoSalir`). El mensaje del proveedor puede llevar la dirección
 * de la clienta: va a Sentry (limpio) y lo que sale del paso es solo el código.
 */
function rechazoDelProveedor(r: Recomendacion, error: { name?: string; message?: string; statusCode?: number | null }): ResultadoEnvio {
  const incierto = correoPudoSalir(error);
  Sentry.captureMessage(incierto ? '[decision] el proveedor de correo no ha confirmado el envío' : '[decision] el proveedor de correo no ha aceptado el envío', {
    level: 'warning', tags: { area: 'decision-os' },
    extra: { recomendacionId: r.id, studioId: r.studioId, proveedor: error.name, detalle: limpiarTexto(error.message ?? '') },
  });
  if (incierto) return { ok: false, codigo: 'EMAIL_INCIERTO' };
  return { ok: false, codigo: 'EMAIL_RECHAZADO' };
}

/**
 * El botón de los mensajes comerciales del motor (Crecimiento F3): a la página
 * de reservas del estudio, con la etiqueta de la campaña de Autopilot si sigue
 * existiendo, para que lo que consigue se mida en Campañas. Sin slug no hay
 * botón (el mensaje ya se entiende solo); sin la campaña, el enlace va limpio.
 * Solo una etiqueta de campaña, nunca nada de la clienta. Con `sesionId` (una
 * invitación) abre directamente esa clase.
 */
async function botonReservar(studioId: string, slug: string | null | undefined, sesionId: string | null = null): Promise<{ url: string; texto: string } | null> {
  if (!slug) return null;
  const origen = origenPublico(appUrl());
  const ruta = rutaPaginaReservas(slug);
  const url = (await dbHayCampanaAutopilot(studioId))
    ? enlaceDeCampana(origen, ruta, CAMPANA_AUTOPILOT.etiqueta)
    : `${origen}${ruta}`;
  if (!sesionId) return { url, texto: 'Reservar clase' };
  return { url: `${url}${url.includes('?') ? '&' : '?'}sesion=${encodeURIComponent(sesionId)}`, texto: 'Reservar mi plaza' };
}

// Lo que devuelven los ejecutores a su paso es un CÓDIGO (`ResultadoEnvio`), no una frase: lo que
// devuelve un `step.run` lo guarda Inngest (EE. UU.). La frase (`detalleDeEnvio`) se escribe fuera,
// sin email ni teléfono de la socia, y el mensaje de error del proveedor va a Sentry, no al paso.

/** El enlace de baja de las ofertas del estudio: el mismo de Automatizaciones y Campañas. */
function enlaceBajaOfertas(studioId: string, socioId: string): string {
  return `${appUrl()}/api/marketing/baja?token=${firmarBajaMarketing(studioId, socioId)}`;
}

// Al aprobar una recomendación de CONTACTO_MANUAL («Enviarle el mensaje», o el
// piloto automático): se le manda a la socia el mensaje orientado a ELLA (no el
// motivo del propietario), por WhatsApp si la recomendación es de ese canal y el
// estudio lo tiene conectado, y si no por email. Sin socia o sin mensaje para
// ella, aprobar solo la marca (el botón decía «Hecho», efecto-aprobar.ts).
//
// Pero si HABÍA un mensaje para ella y no sale por ningún canal, FALLA. Antes se
// daba por hecha igual («contáctala por WhatsApp desde la tarjeta», una tarjeta
// que ya no existía): quedaba EJECUTADA, contaba como seguida para el Umbral y
// se medía como si se le hubiera escrito. Los canales son los mismos que mira el
// botón (`canalesSocia`), así que «Enviarle el mensaje» solo sale donde hay por
// dónde; aquí se vuelven a mirar porque pueden cambiar entre el clic y el envío.
// Un mensaje comercial, además, solo si ha aceptado recibir ofertas y siempre con
// el enlace de baja, también en el WhatsApp.
async function ejecutarContactoSocia(r: Recomendacion): Promise<ResultadoEnvio> {
  if (!r.socioId) return { ok: true, codigo: 'CONTACTO_SIN_CLIENTE' };
  const [{ data: socio }, studio, conIA] = await Promise.all([
    // Acotada a SU estudio, como en `ejecutarEnvioEmail`.
    requireSupabaseAdmin().from('socios').select('nombre, email, telefono, consentimiento_marketing_texto').eq('id', r.socioId).eq('studio_id', r.studioId).maybeSingle(),
    resolverMarcaEstudio(r.studioId),
    dbRedaccionIaActiva(r.studioId),
  ]);
  const veto = await vetoDeMarketing(r, r.socioId);
  if (veto) return { ok: false, codigo: veto };
  // Una deuda se comprueba AL ENVIAR, no cuando se generó la recomendación: si
  // ya ha pagado no se le escribe, y si ha pagado parte se le dice lo que queda.
  let datos = r.datosUsados;
  if (r.tipo === 'COBRAR_PENDIENTE' && motivoDeCobro(datos) === 'DEUDA') {
    const deuda = (await deudasVigentesDeSocias(r.studioId, [r.socioId]))?.get(r.socioId) ?? null;
    if (deuda === null) return { ok: false, codigo: 'CONTACTO_DEUDA_SIN_COMPROBAR' };
    if (deuda <= 0) return { ok: false, codigo: 'CONTACTO_DEUDA_SALDADA' };
    datos = { ...datos, total: deuda };
  }
  const base = mensajeParaSocia(r.tipo, datos, studio.nombre ?? '');
  if (!base) return { ok: true, codigo: 'CONTACTO_SIN_MENSAJE' };
  if (!socio) return { ok: false, codigo: 'CONTACTO_SIN_FICHA' };

  // WhatsApp de VERDAD (Meta Cloud API, no Twilio — se retiró: en producción no
  // existía ninguna variable TWILIO_*) si la recomendación es de ese canal y el
  // estudio tiene su WhatsApp Business conectado. Si Meta lo rechaza, cae al
  // email.
  //
  // Texto y no plantilla: `mensaje.cuerpo` lo reescribe la IA para cada socia,
  // así que no hay cuerpo fijo que Meta pueda aprobar de antemano. Fuera de la
  // ventana de 24 h devuelve 131047 — y ahí ese respaldo por email deja de ser
  // un detalle y pasa a ser el camino normal, que es justo por lo que este
  // emisor no necesita plantilla propia.
  const porWhatsapp = r.accion.tipo === 'CONTACTO_MANUAL' && r.accion.canal === 'WHATSAPP' && !!socio.telefono;
  const whatsapp = porWhatsapp ? whatsappDelEstudio(await dbGetIntegracionConfig(r.studioId, 'WHATSAPP')) : null;
  const apiKey = process.env.RESEND_API_KEY;
  const permiso = base.comercial
    ? (await permisoComercial(r.studioId, [{ id: r.socioId, email: socio.email, consentimiento_marketing_texto: socio.consentimiento_marketing_texto }])).get(r.socioId)
    : undefined;
  const correoRoto = permiso?.correoRoto ?? false;
  const canales = canalesSocia({
    accion: r.accion, socia: socio, whatsappConectado: !!whatsapp, emailConfigurado: emailConfigurado(apiKey),
    comercial: base.comercial, consentimientoVigente: permiso?.consentimientoVigente ?? false, correoRoto,
  });
  if (!puedeEscribirle(canales)) {
    return { ok: false, codigo: 'NO_LLEGA', noLlega: { sinPermisoOfertas: canales.sinPermisoOfertas === true, tieneEmail: !!socio.email, porWhatsapp, correoRoto } };
  }

  // Mismo mensaje, reescrito con IA para que suene personal (falla-suave). Solo
  // ahora que se sabe que hay por dónde mandárselo.
  const mensaje = await personalizarMensajeSocia(base, {
    nombreEstudio: studio.nombre ?? '', tipo: r.tipo, datosUsados: datos, conIA: conIA && await admiteIA(r, r.socioId),
    // El importe que se reclama es el comprobado ahora: la reescritura no lo toca.
    literalesObligatorios: r.tipo === 'COBRAR_PENDIENTE' && typeof datos.total === 'number' ? [`${datos.total}€`] : [],
  });
  // LSSI: toda comunicación comercial lleva enlace de baja, también la de WhatsApp
  // (como el motor de marketing). Después de la IA, para que no lo toque.
  const baja = base.comercial ? enlaceBajaOfertas(r.studioId, r.socioId) : null;

  if (canales.whatsapp && whatsapp) {
    const cuerpo = baja ? `${mensaje.cuerpo}\n\nPara dejar de recibir ofertas de ${studio.nombre || 'tu estudio'}: ${baja}` : mensaje.cuerpo;
    // A lo sumo UNA vez por recomendación (lib/decision/reserva-contacto.ts): un reintento del paso tras una caída o un
    // timeout NO vuelve a llamar a Meta, que puede haber aceptado ya el mensaje. Tampoco se cambia de canal si no se
    // sabe si salió: el mismo mensaje por email sería un duplicado.
    const wa = await contactarWhatsAppUnaVez({
      almacen: almacenContactoSupabase(requireSupabaseAdmin() as unknown as ClienteContacto, r.id, r.studioId),
      token: randomUUID(),
      enviar: () => enviarWhatsAppTexto(whatsapp, socio.telefono, cuerpo),
      sinMarcaEsIncierto: aprobadaAntesDelCorte(r.resueltoEn),
      avisarFalloAnotar: estado => Sentry.captureMessage('[decision] no se pudo anotar el resultado del WhatsApp', { level: 'warning', tags: { area: 'decision', estado } }),
    });
    if (wa === 'ENVIADO') return { ok: true, codigo: 'CONTACTO_WHATSAPP_ENVIADO' };
    if (wa === 'INCIERTO') {
      // Nadie lo vería si no: la propietaria solo lo lee en Actividad (revisión independiente, hallazgo 4).
      Sentry.captureMessage('[decision] WhatsApp incierto: no se reenvía', { level: 'warning', tags: { area: 'decision', fn: 'contactar-socia' }, extra: { recomendacionId: r.id, studioId: r.studioId } });
      return { ok: false, codigo: 'CONTACTO_WHATSAPP_INCIERTO' };
    }
    // RECHAZADO → sigue al respaldo por email, si lo hay
    if (!canales.email) return { ok: false, codigo: 'CONTACTO_WHATSAPP_RECHAZADO' };
  }

  const resend = new Resend(apiKey);
  const accion = base.comercial ? await botonReservar(r.studioId, studio.slug) : null;
  const html = correoAutomatizacion({
    socioNombre: socio.nombre, titulo: mensaje.asunto, mensaje: mensaje.cuerpo,
    marca: marcaCorreoDesde(studio, 'Tu estudio'),
    ...(baja ? { unsubscribeUrl: baja } : {}),
    ...(accion ? { accion } : {}),
  });
  const { error } = await resend.emails.send(
    {
      from: remitentePorMarca(studio.nombre || 'Tentare'), to: [socio.email as string], subject: mensaje.asunto, html,
      ...(studio.replyTo ? { replyTo: studio.replyTo } : {}),
    },
    { idempotencyKey: r.id }
  );
  if (error) return rechazoDelProveedor(r, error);
  return { ok: true, codigo: 'CONTACTO_EMAIL_ENVIADO' };
}

/**
 * El `onFailure` del ejecutor: agotó sus reintentos (la base de datos caída al
 * leerla o al cerrarla, un paso que lanza siempre) y la recomendación se quedaba
 * APROBADA para siempre —«Cobro en marcha» sin fin en la pantalla, y el motor sin
 * poder volver a proponerla, porque `dbUpsertRecomendacion` no toca una
 * APROBADA—. Aquí se cierra como FALLIDA diciendo qué revisar, porque no se sabe
 * hasta dónde llegó (`detalleInterrumpida`), con su línea en Actividad.
 *
 * Es seguro aunque el run cobrara algo antes de morir: solo pasa de APROBADA
 * (si ya se cerró, no la toca), y volver a cobrar no duplica el cargo —
 * `cobrarReciboOffSession` solo cobra un recibo PENDIENTE o FALLIDO, con
 * compare-and-set e idempotencia por recibo e intento—.
 *
 * Lo que llega es el `inngest/function.failed` con el evento original en
 * `data.event` (FailureEventPayload); se lee también `data` a secas, como en
 * campanas.ts, porque si no encuentra el id la recomendación se queda atascada
 * exactamente igual que antes y nadie lo notaría.
 */
async function cerrarEjecucionInterrumpida(evento: unknown): Promise<void> {
  const e = evento as { data?: { event?: { data?: unknown } } } | undefined;
  const datos = (e?.data?.event?.data ?? e?.data) as { recomendacionId?: unknown; efecto?: unknown } | undefined;
  const recomendacionId = typeof datos?.recomendacionId === 'string' ? datos.recomendacionId : null;
  if (!recomendacionId) {
    console.error('[decision-ejecutar-recomendacion:onFailure] sin el id de la recomendación', JSON.stringify(evento));
    return;
  }
  const r = await dbGetRecomendacion(recomendacionId);
  // Sin poder leerla, que Inngest lo reintente: callar aquí la deja atascada.
  if (r === undefined) throw new Error(`[onFailure] no se ha podido leer la recomendación ${recomendacionId}`);
  if (!r || r.estado !== 'APROBADA') return;

  const efecto = esEfectoAprobar(datos?.efecto) ? datos.efecto : null;
  const loQuePaso: ResultadoEjecucion = { detalle: detalleInterrumpida(r.accion.tipo, efecto), interrumpida: true };
  const t = await dbTransicionarRecomendacion(recomendacionId, r.studioId, 'APROBADA', 'FALLIDA', {
    resueltoEn: new Date().toISOString(), resultado: loQuePaso,
  });
  if (!t.ok) {
    if (t.noEstaba) return; // otra vía la cerró entre la lectura y aquí
    throw new Error(`[onFailure] no se ha podido cerrar la recomendación ${recomendacionId}`);
  }
  const nombreSocia = typeof r.datosUsados.nombre === 'string' ? r.datosUsados.nombre : null;
  await dbLogActividadReciente({
    studioId: r.studioId, tipo: 'DECISION_GESTIONADA',
    texto: lineaActividad({ titulo: r.titulo, nombreSocia, ok: false, resultado: loQuePaso }),
    socioId: r.socioId, origen: r.resueltoPor === 'AUTONOMIA' ? 'TENTARE' : 'EQUIPO',
  });
}

/** Relee la recomendación por id DENTRO de un paso (nunca sale de él). Sin poder leerla, lanza: Inngest reintenta. */
async function leerRecomendacion(recomendacionId: string): Promise<Recomendacion> {
  const r = await dbGetRecomendacion(recomendacionId);
  if (!r) throw new Error(`No se ha podido leer la recomendación ${recomendacionId}`);
  return r;
}

/**
 * La línea de Actividad de una recomendación ejecutada. El título y el nombre de la
 * clienta se leen aquí, dentro del paso que la escribe: no salen hacia Inngest.
 */
async function registrarActividadDeEjecucion(p: {
  recomendacionId: string; studioId: string; socioId: string | null; origen: 'EQUIPO' | 'TENTARE';
  ok: boolean; resultado: ResultadoEjecucion;
}): Promise<void> {
  const r = await dbGetRecomendacion(p.recomendacionId);
  if (r === undefined) throw new Error(`No se ha podido leer la recomendación ${p.recomendacionId}`);
  const nombreSocia = typeof r?.datosUsados.nombre === 'string' ? r.datosUsados.nombre : null;
  await dbLogActividadReciente({
    studioId: p.studioId, tipo: 'DECISION_GESTIONADA',
    texto: lineaActividad({ titulo: r?.titulo ?? 'Recomendación gestionada', nombreSocia, ok: p.ok, resultado: p.resultado }),
    socioId: p.socioId, origen: p.origen,
  });
}

export const ejecutarRecomendacion = inngest.createFunction(
  {
    id: 'decision-ejecutar-recomendacion', triggers: [{ event: EVENTS.DECISION_APPROVED }], retries: 3,
    // Una ejecución por recomendación a la vez: un evento repetido (el envío de
    // /aprobar que dio error con el evento ya dentro, un reenvío a mano) espera a
    // que termine la primera, y al llegar la encuentra cerrada.
    concurrency: { key: 'event.data.recomendacionId', limit: 1 },
    onFailure: async ({ event }) => { await cerrarEjecucionInterrumpida(event); },
  },
  async (ctx) => {
    const { event, step, attempt } = ctx;
    const retirada = await estudioRetirado(ctx, (event.data as { recomendacionId: string }).recomendacionId, true);
    if (retirada) {
      // La ejecución sigue en la cola, que mira el estado y los recibos antes de cobrar o enviar.
      const data = event.data as { recomendacionId: string } & Record<string, unknown>;
      await step.run('traspasar-a-cola', async () => {
        await encolarYDespertar(requireSupabaseAdmin(), COLA_DECISION_EJECUTAR, [{ clave: data.recomendacionId, carga: { ...data, studioId: retirada } }]);
        return null;
      });
      return { traspasada: 1 };
    }
    // `efecto` y `reciboIds`: lo que enseñaba el botón que aprobó la propietaria
    // (app/api/decisiones/[id]/aprobar), comprobado allí contra la recomendación
    // de ese momento. El piloto automático no los manda —nadie vio un botón—, y
    // un evento encolado antes de este cambio tampoco: entonces se ejecuta lo que
    // diga la recomendación, como siempre.
    const { recomendacionId, efecto, reciboIds: reciboIdsAprobados } = event.data as { recomendacionId: string; efecto?: unknown; reciboIds?: unknown };
    const efectoAprobado = esEfectoAprobar(efecto) ? efecto : null;

    // Lo que devuelve un paso lo guarda Inngest (EE. UU.): de la recomendación solo
    // salen ids y enums (`controlEjecucionDe`); su título, su motivo y los datos de la
    // clienta se releen por id DENTRO de cada paso que los necesita. Id nuevo a
    // propósito: el `fetch` de antes devolvía la recomendación entera.
    const control = await step.run('leer-recomendacion-control', async () => {
      const r = await dbGetRecomendacion(recomendacionId);
      // Un fallo de la base de datos no es «no existe»: antes salía de aquí sin
      // hacer nada y la recomendación se quedaba APROBADA para siempre. Lanzar
      // hace que Inngest lo reintente; agotados los reintentos, `onFailure`.
      if (r === undefined) throw new Error(`No se ha podido leer la recomendación ${recomendacionId}`);
      return r ? controlEjecucionDe(r) : null;
    });
    if (!control) return { ok: false, motivo: 'Recomendación no encontrada' };
    if (control.estado !== 'APROBADA') return { ok: false, motivo: `Estado inesperado: ${control.estado}` };

    let resultado: { ok: boolean; detalle: string; cobro?: ResumenCobro; incierto?: true };
    // Lo que devuelven los pasos de envío es un código: la frase se escribe aquí fuera.
    const deEnvio = (e: ResultadoEnvio) => ({
      ok: e.ok,
      detalle: detalleDeEnvio(e, e.conCodigoDescuento ? generarCodigoReactivacion(recomendacionId) : null),
      ...(envioIncierto(e) ? { incierto: true as const } : {}),
    });

    if (efectoAprobado === 'MARCAR') {
      // El botón decía «Hecho»: aprobar no manda nada ni cobra nada, aunque la
      // recomendación sea de contacto (sin mensaje para ella, o sin por dónde
      // enviárselo cuando se aprobó). Nunca se hace más de lo que dijo el botón.
      resultado = { ok: true, detalle: 'Marcada como gestionada.' };
    } else if (control.accionTipo === 'ENVIAR_EMAIL') {
      resultado = deEnvio(await step.run('enviar-email-codigo', () =>
        conErrorSeguro('enviar-email', { recomendacionId }, async () => ejecutarEnvioEmail(await leerRecomendacion(recomendacionId)))
          .then(e => conReintento(e, attempt))
      ));
    } else if (control.accionTipo === 'COBRAR_RECIBOS') {
      // Solo los recibos que enseñó la tarjeta (`recibosACobrar`): la fila de
      // RECUPERAR_PAGOS es una por estudio y cada análisis la refresca en el sitio.
      const reciboIds = recibosACobrar(control.reciboIds, reciboIdsAprobados);
      // Solo ids (recibo y clienta).
      const recibosInfo = await step.run('recibos-info', async () => {
        // Acotada al estudio: la cobranza ya filtra por él, esto es no leer
        // siquiera un recibo ajeno (los ids vienen de la fila, que no es de fiar sola).
        const { data, error } = await requireSupabaseAdmin().from('recibos').select('id, socio_id').in('id', reciboIds).eq('studio_id', control.studioId);
        // Un fallo de la base de datos no es «recibo no encontrado»: los daba
        // todos por no encontrados y la cerraba FALLIDA con un motivo falso.
        // Lanzar lo reintenta (aún no se ha cobrado nada). Mensaje fijo: el de la
        // base de datos no viaja a Inngest.
        if (error) throw new Error(`No se han podido leer los recibos de la recomendación ${recomendacionId} (${error.code ?? 'sin código'})`);
        return (data ?? []) as Array<{ id: string; socio_id: string | null }>;
      });
      // Lo de cada recibo, tal cual lo dice la cobranza: con eso se escribe el
      // desglose (resultado-ejecucion.ts) que leen la tarjeta, Actividad y el
      // director, en vez de dar por cobrado todo lo que la tarjeta proponía.
      // Los que aprobó y ya no están en la recomendación (un análisis la
      // refrescó entre comprobar y aprobar) no se cobran, pero se dicen.
      const intentos: IntentoCobro[] = recibosAprobadosFuera(control.reciboIds, reciboIdsAprobados)
        .map(() => ({ ok: false, errorCode: 'NO_PENDIENTE', error: FUERA_DE_LA_RECOMENDACION }));
      const encontrados = new Set(recibosInfo.map(i => i.id));
      for (const id of reciboIds) {
        if (!encontrados.has(id)) intentos.push({ ok: false, errorCode: 'NO_ENCONTRADO', error: 'Recibo no encontrado' });
      }
      for (const info of recibosInfo) {
        if (!info.socio_id) { intentos.push({ ok: false, error: 'Recibo sin cliente asociado' }); continue; }
        // El recibo de una penalización solo se cobra con el cobro ya decidido
        // (RECIBO_CREADO), el mismo guardia que «Cobrar online». `pagosEnRiesgo` ya
        // no los propone; esto cubre una recomendación creada antes de ese filtro
        // o una penalización que cambió de estado entre proponer y aprobar.
        // Step PROPIO, nuevo (no se muta `cobrar-*`, que cambiaría su id en los
        // replays), y solo para esos recibos: el resto no gasta un step más. Lo que
        // devuelve es `null` o `{ mensaje }` (una frase fija del catálogo de cobros).
        if (!cobroManualDeRecibo(info.id).ok) {
          const bloqueo = await step.run(`guardia-penalizacion-${info.id}`, () =>
            conErrorSeguro('guardia-penalizacion', { recomendacionId, reciboId: info.id }, async () => {
              const b = await bloqueoCobroManualDePenalizacion(requireSupabaseAdmin(), { studioId: control.studioId, reciboId: info.id });
              return b ? { mensaje: b.mensaje } : null;
            })
          );
          if (bloqueo) { intentos.push({ ok: false, error: bloqueo.mensaje }); continue; }
        }
        // A-10: sin idempotencyKey explícita — cobrarReciboOffSession la deriva del
        // reciboId, de modo que este ejecutor y la aprobación manual comparten la
        // misma clave y Stripe no duplica el cargo del mismo recibo. El paso conserva
        // su id (un cobro memorizado en un replay no se repite) y devuelve solo los
        // campos que lee `resumirCobro`.
        const r = await step.run(`cobrar-${info.id}`, () =>
          conErrorSeguro('cobrar', { recomendacionId, reciboId: info.id }, async () =>
            intentoDeCobro(await cobrarReciboOffSession({ reciboId: info.id, socioId: info.socio_id!, studioId: control.studioId }))
          )
        );
        intentos.push(r);
      }
      const cobro = resumirCobro(intentos);
      resultado = { ok: cobroEjecutado(cobro), detalle: detalleCobro(cobro), cobro };
    } else if (control.accionTipo === 'CONTACTO_MANUAL') {
      // Aprobar una recomendación de contacto → enviar el mensaje a la socia.
      resultado = deEnvio(await step.run('contactar-socia-codigo', () =>
        conErrorSeguro('contactar-socia', { recomendacionId }, async () => ejecutarContactoSocia(await leerRecomendacion(recomendacionId)))
          .then(e => conReintento(e, attempt))
      ));
    } else {
      // MARCAR_GESTIONADO (avisos de horario, etc.): informativo, sin efecto externo.
      resultado = { ok: true, detalle: 'Marcada como gestionada.' };
    }

    const resueltoEn = await step.run('now', async () => new Date().toISOString());
    // Lo que pasó, en la misma fila y el mismo UPDATE que el estado: es lo que
    // lee la tarjeta tras «Cobrar ahora» (GET /api/decisiones/[id]/estado).
    const loQuePaso: ResultadoEjecucion = { detalle: resultado.detalle, ...(resultado.cobro ? { cobro: resultado.cobro } : {}), ...(resultado.incierto ? { incierto: true as const } : {}) };
    // Quién firma la línea del feed: el piloto automático aprueba con
    // resuelto_por='AUTONOMIA' (aprobar_recomendacion_autonoma) y eso lo hizo
    // Tentare solo. Si la aprobó la propietaria, la decisión es suya y Tentare
    // solo la ejecuta: es actividad del equipo.
    const origenActividad = control.resueltoPor === 'AUTONOMIA' ? 'TENTARE' : 'EQUIPO';
    // Traza visible en el feed "Actividad" del Centro (antes aprobar no dejaba
    // rastro alguno). Un cobro dice lo que se cobró y lo que no —antes era
    // «Gestionada: Se quedaron 2 pagos sin completar», sin un solo euro—, y sin
    // «No se pudo completar» delante de uno que pudo entrar (lineaActividad). El
    // texto (título y nombre de la clienta) se arma DENTRO del paso, releyendo por id.
    const registrarActividad = (ok: boolean) => () =>
      conErrorSeguro('log-actividad', { recomendacionId }, () =>
        registrarActividadDeEjecucion({ recomendacionId, studioId: control.studioId, socioId: control.socioId, origen: origenActividad, ok, resultado: loQuePaso })
      );

    // Cerrarla (APROBADA → EJECUTADA o FALLIDA, con lo que pasó). Un fallo de la
    // base de datos la dejaba APROBADA para siempre: «Cobro en marcha» sin fin y
    // el motor sin poder volver a proponerla. Lanzar dentro del paso hace que
    // Inngest reintente SOLO este paso —lo de antes, cobros incluidos, está
    // memorizado y no se repite—, y si se agotan los reintentos, `onFailure`.
    // `noEstaba` no es un fallo: otra vía la movió (abajo). Devuelve solo
    // `{ ok, noEstaba }`: el `motivo` de la base de datos no viaja a Inngest.
    const cerrar = (hacia: 'EJECUTADA' | 'FALLIDA') => async () => {
      const t = await dbTransicionarRecomendacion(recomendacionId, control.studioId, 'APROBADA', hacia, { resueltoEn, resultado: loQuePaso });
      if (!t.ok && !t.noEstaba) throw new Error(`No se ha podido cerrar la recomendación ${recomendacionId} como ${hacia}`);
      return cierreSeguro(t);
    };

    // A-17: el insert del outcome y la programación de la medición van GATEADOS
    // por la transición real APROBADA→EJECUTADA. Sin esto, un segundo run del
    // ejecutor sobre la misma recomendación (doble aprobación / reintento no
    // memoizado) insertaba OTRA fila outcome 'EJECUTADA' —sin unicidad en la
    // tabla—, y luego dbGetOutcomePorRecomendacion (maybeSingle) fallaba con >1
    // fila: la medición no actualizaba nada y el outcome quedaba PENDIENTE para
    // siempre. Con el guard, solo el run que efectivamente transiciona escribe.
    const trans = resultado.ok
      ? await step.run('marcar-ejecutada', () => conErrorSeguro('marcar-ejecutada', { recomendacionId }, cerrar('EJECUTADA')))
      : await step.run('marcar-fallida', () => conErrorSeguro('marcar-fallida', { recomendacionId }, cerrar('FALLIDA')));
    if (trans.ok && resultado.ok) {
      await step.run('outcome-ejecutada', () => conErrorSeguro('outcome-ejecutada', { recomendacionId }, () => dbInsertOutcome({
        studioId: control.studioId, recomendacionId, evento: 'EJECUTADA', outcome: 'PENDIENTE',
        senalObservada: null, ventanaDias: ventanaDiasDe(control.tipo), medidoEn: null,
        impactoReal: null, confianzaMedicion: null, // aún no medido — lo rellena medirOutcomeFn
      })));
      // ID único por recomendación para evitar deduplicación erróneaó del mismo evento
      await step.sendEvent(`medicion-${recomendacionId}`, { name: EVENTS.DECISION_MEASURE, data: { recomendacionId } });
      await step.run('log-actividad', registrarActividad(resultado.ok));
    } else if (trans.ok) {
      await step.run('log-actividad-fallo', registrarActividad(resultado.ok));
    } else if (!trans.noEstaba) {
      // Solo con un cierre memorizado por el código de antes, que no lanzaba: la
      // función falla y `onFailure` la cierra, en vez de dejarla APROBADA.
      throw new Error(`No se ha podido cerrar la recomendación ${recomendacionId}`);
    } else if (resultado.cobro && pudoMoverDinero(resultado.cobro)) {
      // Ya no estaba APROBADA al ir a cerrarla, y este run ha movido dinero. Pasa
      // si /aprobar la devolvió a PENDIENTE (el envío del evento dio error con el
      // evento ya dentro) mientras aquí se cobraba: la tarjeta vuelve a ofrecer
      // «Cobrar ahora» sobre lo que ya se cobró. El recibo no se cobra dos veces
      // —`cobrarReciboOffSession` lo comprueba—, pero lo cobrado no puede
      // quedarse sin rastro: su línea en Actividad, y Sentry para mirarlo.
      await step.run('cobro-sin-cerrar', async () => {
        await registrarActividad(resultado.ok)();
        Sentry.captureMessage('[decision] cobro hecho sobre una recomendación que ya no estaba APROBADA: revisar la tarjeta y el recibo', {
          level: 'error', tags: { area: 'decision-os' },
          extra: { recomendacionId, studioId: control.studioId, detalle: resultado.detalle },
        });
      });
    }

    // Solo el desenlace: el detalle y el desglose del cobro ya están en la fila.
    return { ok: resultado.ok };
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// F4 · MEDIR OUTCOME — un run por recomendación ejecutada, con sleepUntil
// durable (Arquitectura §6 F4): no consume cómputo mientras espera.
// ═══════════════════════════════════════════════════════════════════════════
// Cada consulta va acotada al estudio de la recomendación (`studio_id`): corre
// con service-role, sin RLS, y los ids que lleva la fila (`socio_id`,
// `reciboIds`, `sesion_id`) no bastan por sí solos — la FK a socios es global.
// Sin el filtro, un id de otro estudio medía con datos ajenos y el resultado
// quedaba en el outcome de este. Lo cobrado se lee con situacion-recibo.ts:
// neto de reembolsos, nunca `estado === 'COBRADO'` y el importe en bruto.
type FilaReciboMedicion = { estado: string; importe: number; importe_devuelto: number | null };
const cobradoDe = (x: FilaReciboMedicion) => ({ estado: x.estado, importe: x.importe, importeDevuelto: x.importe_devuelto });

async function construirSenalMedicion(r: Recomendacion): Promise<SenalMedicion> {
  if (r.tipo === 'RECUPERAR_PAGOS' && r.accion.tipo === 'COBRAR_RECIBOS') {
    const { data: recibos } = await requireSupabaseAdmin().from('recibos')
      .select('estado, importe, importe_devuelto').in('id', r.accion.reciboIds).eq('studio_id', r.studioId);
    const total = recibos?.length ?? 0;
    const cobradosFilas = ((recibos ?? []) as FilaReciboMedicion[]).filter(x => situacionRecibo(cobradoDe(x)) === 'COBRADO');
    const importeCobradoEur = cobradosFilas.reduce((suma, x) => suma + importeIngresado(cobradoDe(x)), 0);
    return {
      reservaAsistidaPosterior: false, suscripcionCancelada: false, suscripcionRenovada: false,
      recibosCobrados: cobradosFilas.length, recibosTotal: total, importeCobradoEur, precioMensualPlanEur: null,
      plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0,
    };
  }

  // COBRAR_PENDIENTE (reclamo manual, sin reciboIds): antes caía a la rama de
  // socioId con recibos=0 → medirOutcome lo daba SIEMPRE por NEGATIVO aunque la
  // socia pagara. Se miran sus recibos ya vencidos al reclamar y cuántos están
  // ya COBRADO tras la ventana de medición.
  if (r.tipo === 'COBRAR_PENDIENTE' && r.socioId) {
    const { data: recibos } = await requireSupabaseAdmin()
      .from('recibos').select('estado, fecha_vencimiento, importe, importe_devuelto').eq('socio_id', r.socioId).eq('studio_id', r.studioId);
    const corte = new Date(r.resueltoEn ?? 0).getTime();
    const relevantes = ((recibos ?? []) as Array<FilaReciboMedicion & { fecha_vencimiento: string }>)
      .filter(x => new Date(x.fecha_vencimiento).getTime() <= corte);
    const total = relevantes.length;
    const cobradosFilas = relevantes.filter(x => situacionRecibo(cobradoDe(x)) === 'COBRADO');
    const importeCobradoEur = cobradosFilas.reduce((suma, x) => suma + importeIngresado(cobradoDe(x)), 0);
    return {
      reservaAsistidaPosterior: false, suscripcionCancelada: false, suscripcionRenovada: false,
      recibosCobrados: cobradosFilas.length, recibosTotal: total, importeCobradoEur, precioMensualPlanEur: null,
      plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0,
    };
  }

  // LLENAR_PLAZAS (Agenda A4): el desenlace es de la CLASE, no de una socia —
  // ¿acabó llenándose? Va antes del early-return de `!r.socioId` porque estas
  // recomendaciones nunca llevan socioId y, si no, caerían en el saco de "sin
  // señal" y su outcome sería NEUTRO siempre (el bucle de aprendizaje del
  // pronóstico nunca se cerraría).
  if (r.tipo === 'LLENAR_PLAZAS' && r.sesionId) {
    const admin = requireSupabaseAdmin();
    const [{ data: sesion }, { data: reservas }] = await Promise.all([
      admin.from('sesiones').select('aforo_maximo, inicio, cancelada').eq('id', r.sesionId).eq('studio_id', r.studioId).maybeSingle(),
      admin.from('reservas').select('estado, creado_en').eq('sesion_id', r.sesionId).eq('studio_id', r.studioId),
    ]);
    const vacio = {
      reservaAsistidaPosterior: false, suscripcionCancelada: false, suscripcionRenovada: false,
      recibosCobrados: 0, recibosTotal: 0, importeCobradoEur: 0, precioMensualPlanEur: null,
      plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0,
    };
    const aforo = Number(sesion?.aforo_maximo ?? 0);
    // Sesión borrada, cancelada, sin aforo, o que todavía no se ha dado: no hay
    // desenlace que juzgar (`plazasLibresFinales: null` → NEUTRO sin señal).
    if (!sesion || sesion.cancelada || aforo <= 0) return vacio;
    if (new Date(sesion.inicio as string).getTime() > Date.now()) return vacio;

    // Mismos estados que ESTADOS_OCUPAN_PLAZA (lib/decision/senales.ts): la
    // lista de espera y las pendientes de aprobación no ocupan asiento.
    const ocupan = (reservas ?? []).filter((x: { estado: string }) =>
      x.estado === 'CONFIRMADA' || x.estado === 'ASISTIDA' || x.estado === 'NO_ASISTIO');
    const desde = new Date(r.resueltoEn ?? 0).getTime();
    return {
      ...vacio,
      plazasLibresFinales: Math.max(0, aforo - ocupan.length),
      plazasVendidasTrasLaAccion: ocupan.filter((x: { creado_en: string }) => new Date(x.creado_en).getTime() > desde).length,
    };
  }

  // INVITAR_A_CLASE (Llenar clases): ¿reservó ESA clase después de invitarla?
  if (r.tipo === 'INVITAR_A_CLASE' && r.sesionId && r.socioId) {
    const { data: reservas } = await requireSupabaseAdmin().from('reservas').select('estado')
      .eq('sesion_id', r.sesionId).eq('socio_id', r.socioId).eq('studio_id', r.studioId)
      .in('estado', ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO']).gt('creado_en', r.resueltoEn ?? new Date(0).toISOString());
    return {
      reservaAsistidaPosterior: false, suscripcionCancelada: false, suscripcionRenovada: false,
      recibosCobrados: 0, recibosTotal: 0, importeCobradoEur: 0, precioMensualPlanEur: null,
      plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0, reservoLaClase: (reservas ?? []).length > 0,
    };
  }

  if (!r.socioId) {
    return {
      reservaAsistidaPosterior: false, suscripcionCancelada: false, suscripcionRenovada: false,
      recibosCobrados: 0, recibosTotal: 0, importeCobradoEur: 0, precioMensualPlanEur: null,
      plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0,
    };
  }

  const resueltoEnISO = r.resueltoEn ?? new Date(0).toISOString();
  const [{ data: reservas }, { data: suscripciones }] = await Promise.all([
    requireSupabaseAdmin().from('reservas').select('creado_en').eq('socio_id', r.socioId).eq('studio_id', r.studioId).eq('estado', 'ASISTIDA').gt('creado_en', resueltoEnISO),
    requireSupabaseAdmin().from('suscripciones').select('estado, fecha_inicio, plan_id').eq('socio_id', r.socioId).eq('studio_id', r.studioId),
  ]);

  const reservaAsistidaPosterior = (reservas ?? []).length > 0;
  const suscripcionCancelada = (suscripciones ?? []).some((s: { estado: string }) => s.estado === 'CANCELADA');
  const renovada = (suscripciones ?? []).find((s: { estado: string; fecha_inicio: string }) =>
    s.estado === 'ACTIVA' && new Date(s.fecha_inicio).getTime() >= new Date(resueltoEnISO).getTime()
  ) as { plan_id: string } | undefined;

  // Precio al mes del plan de la suscripción renovada — solo se consulta cuando hace
  // falta (no en cada medición), para no pagar una query extra en el caso
  // mayoritario (sin renovación).
  let precioMensualPlanEur: number | null = null;
  if (renovada?.plan_id) {
    const { data: plan } = await requireSupabaseAdmin()
      .from('planes_tarifa').select('precio, tipo, periodicidad_meses').eq('id', renovada.plan_id).eq('studio_id', r.studioId).maybeSingle();
    precioMensualPlanEur = precioMensualDePlanRenovado(plan);
  }

  return {
    reservaAsistidaPosterior, suscripcionCancelada, suscripcionRenovada: !!renovada,
    recibosCobrados: 0, recibosTotal: 0, importeCobradoEur: 0, precioMensualPlanEur,
    plazasLibresFinales: null, plazasVendidasTrasLaAccion: 0,
  };
}

export const medirOutcomeFn = inngest.createFunction(
  { id: 'decision-medir-outcome', triggers: [{ event: EVENTS.DECISION_MEASURE }], retries: 3 },
  async (ctx) => {
    const { event, step } = ctx;
    const { recomendacionId } = event.data as { recomendacionId: string };
    // La medición la recoge el barrido diario de la cola.
    if (await estudioRetirado(ctx, recomendacionId)) return { retirado: 1 };

    // Solo salen el tipo y la fecha de resolución (`controlMedicionDe`): la recomendación
    // se relee por id dentro del paso que mide. Id nuevo: el `fetch` de antes devolvía
    // la recomendación entera, con su título, su motivo y los datos de la clienta.
    const control = await step.run('leer-recomendacion-medicion', async () => {
      const r = await dbGetRecomendacion(recomendacionId);
      // Un fallo de la base de datos no es «no ejecutada»: se reintenta, en vez
      // de perder la medición para siempre.
      if (r === undefined) throw new Error(`No se ha podido leer la recomendación ${recomendacionId}`);
      return r ? controlMedicionDe(r) : null;
    });
    if (!control) {
      return { ok: false, motivo: 'No ejecutada o sin fecha de resolución' };
    }

    const ventanaDias = ventanaDiasDe(control.tipo);
    const fechaMedicion = new Date(new Date(control.resueltoEn).getTime() + ventanaDias * MS_DIA);
    await step.sleepUntil('esperar-ventana', fechaMedicion);

    // La señal son booleanos y contadores. Se relee la recomendación tras la espera
    // (ya EJECUTADA: ni su socia, ni sus recibos, ni su sesión cambian). Id nuevo.
    const senal = await step.run('medir-senal', () =>
      conErrorSeguro('medir-senal', { recomendacionId }, async () => construirSenalMedicion(await leerRecomendacion(recomendacionId)))
    );
    const { outcome, senalObservada, impactoReal, confianzaMedicion } = medirOutcome(control.tipo, senal);

    await step.run('actualizar-outcome', () => conErrorSeguro('actualizar-outcome', { recomendacionId }, async () => {
      const outcomeRow = await dbGetOutcomePorRecomendacion(recomendacionId, 'EJECUTADA');
      if (outcomeRow) {
        await dbActualizarOutcome(outcomeRow.id, {
          outcome, senalObservada, medidoEn: new Date().toISOString(), impactoReal, confianzaMedicion,
        });
      }
    }));

    return { outcome, senalObservada, impactoReal, confianzaMedicion };
  }
);

// Por la cola se ejecutan los MISMOS cuerpos (y las mismas salidas de fallo) que en Inngest.
type Ejecutable = {
  fn: (c: { event: { data: unknown }; step: unknown; attempt: number; enCola?: boolean }) => Promise<unknown>;
  opts: { onFailure?: (c: { event: unknown }) => Promise<void> };
};
const morir = (f: unknown) => async (carga: Record<string, unknown>) =>
  (f as Ejecutable).opts.onFailure?.({ event: { data: carga } });
type Evento = { name: string; data: { recomendacionId: string } };

export const manejadorDecisionAnalizar: Manejador = {
  concurrencia: 3, intentos: 4, arranqueMaxMs: 30_000,
  ejecutar: (carga, paso, attempt) => (analizarEstudio as unknown as Ejecutable).fn({
    event: { data: carga }, attempt, enCola: true,
    step: {
      ...paso,
      // Lo que aprobó el piloto automático: cada una, una tarea de ejecución.
      sendEvent: (id: string, eventos: Evento[]) => paso.run(id, async () => {
        const almacen = almacenSupabase(requireSupabaseAdmin());
        for (const { data } of eventos) {
          await almacen.encolar(COLA_DECISION_EJECUTAR, data.recomendacionId, { studioId: carga.studioId as string, ...data });
        }
        return null;
      }),
    },
  }),
  alMorir: morir(analizarEstudio),
};

export const manejadorDecisionEjecutar: Manejador = {
  concurrencia: 5, intentos: 4, arranqueMaxMs: 30_000,
  ejecutar: (carga, paso, attempt) => (ejecutarRecomendacion as unknown as Ejecutable).fn({
    event: { data: carga }, attempt, enCola: true,
    // La medición no se programa aquí: la recoge el barrido diario.
    step: { ...paso, sendEvent: async () => {} },
  }),
  // Agotados los intentos, FALLIDA: terminal, no se vuelve a ejecutar sola.
  alMorir: morir(ejecutarRecomendacion),
};

class VentanaAbierta extends Error {}

export const manejadorDecisionMedir: Manejador = {
  concurrencia: 5, intentos: 4,
  async ejecutar(carga, paso, attempt) {
    try {
      return await (medirOutcomeFn as unknown as Ejecutable).fn({
        event: { data: carga }, attempt, enCola: true,
        step: { ...paso, sleepUntil: async (_id: string, cuando: Date) => { if (cuando.getTime() > Date.now()) throw new VentanaAbierta(); } },
      });
    } catch (e) {
      // Aún no toca: se cierra la tarea y mañana el barrido la vuelve a crear.
      if (e instanceof VentanaAbierta) return { pendiente: 1 };
      throw e;
    }
  },
};

/** El estudio de un evento que solo trae la recomendación, si hay que retirar esa ejecución; si no, `null`. */
async function estudioRetirado(ctx: unknown, recomendacionId: string, ejecutando = false): Promise<string | null> {
  if ((ctx as { enCola?: boolean }).enCola || !hayProtegidos()) return null;
  const r = await dbGetRecomendacion(recomendacionId);
  // Sin saber de quién es no se sigue: podría ser de un estudio protegido.
  if (r === undefined) throw new Error('No se ha podido leer la recomendación');
  if (ejecutando && (r?.estado === 'EJECUTADA' || r?.estado === 'FALLIDA')) return null;
  return r && retirado(ctx, r.studioId) ? r.studioId : null;
}
