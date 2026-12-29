import * as Sentry from '@sentry/nextjs';
import { mensajeDe } from './mensajes-automatizacion.ts';
import { identidadRegla } from './reglas-identicas.ts';
import type {
  AutomationRule,
  AutomationLog,
  AutomationLogHistoricoIndice,
  Socio,
  Reserva,
  Recibo,
  Sesion,
  TipoClase,
  AccionAutomatica,
  Suscripcion,
  PlanTarifa,
  TriggerRule,
} from '@/lib/types';
import { tieneHistorialPrevio } from '../clientas/estado.ts';
import { ultimaAsistidaPorSocio, ausenciasSinAviso, huboAvisoInactividadReciente } from './senales-inactividad.ts';
import { tieneConsentimientoMarketingVigente } from '../marketing/consentimiento.ts';
import { cumpleMesDia, esCumpleEn } from '../socios/datos-privados.ts';
import { edadEnFecha, EDAD_MAXIMA_PLAUSIBLE } from '../datos-salud/edad.ts';
import { hoyEnEstudio, masDias, TZ_ESTUDIO } from '../utils.ts';
import { elegirMetodoCobro } from '../billing/metodo-cobro.ts';

// Detección de candidatos a notificar, compartida entre el botón "Ejecutar
// ahora" del dashboard (app/api/automatizaciones/run/route.ts) y el cron de
// servidor (lib/inngest/automatizaciones.ts). Vivir en un solo sitio evita que
// las dos vías de ejecución diverjan silenciosamente.

// Los triggers que este motor sabe atender. Si añades una rama abajo, añádelo
// aquí: lo que no esté en este set se reporta como regla muerta.
const TRIGGERS_IMPLEMENTADOS: ReadonlySet<TriggerRule> = new Set<TriggerRule>([
  'AUSENCIA_DIAS',
  'PAGO_PENDIENTE_DIAS',
  'PAGO_MENSUAL_DIA_10',
  'CLASE_MANANA',
  'CLASE_LLENA_RECURRENTE',
  'BONO_SESIONES_BAJAS',
  'NUEVA_SOCIA',
  'RENOVACION_COBRADA',
  'CUMPLEANOS',
]);

// ⚠️ REVISIÓN LEGAL. Felicitar el cumpleaños es comunicación comercial y no se
// le manda a una menor: 18 y no los 14 de la LOPDGDD (art. 7) para el
// consentimiento, a propósito más estricto. Sin fecha COMPLETA no se sabe la
// edad, así que tampoco se felicita.
export const EDAD_MINIMA_FELICITAR = 18;

/**
 * La edad con la que se decide felicitar, o `null` si la fecha no sirve: vacía,
 * imposible o de relleno (un 1900-01-01 de una importación no es una alumna de
 * 126 años que cumple el 1 de enero). La comparte la cifra de alcance.
 */
export function edadParaFelicitar(fechaNacimiento: unknown, hoy: string): number | null {
  const edad = edadEnFecha(fechaNacimiento, hoy);
  return edad === null || edad > EDAD_MAXIMA_PLAUSIBLE ? null : edad;
}

/**
 * ¿Se la felicita hoy? Su cumpleaños es el día de Madrid `hoy` (29-F → 1-M en
 * año no bisiesto) y es mayor de edad con la fecha completa. La regla vive
 * aquí UNA vez: la usan este motor y el CUMPLEANOS del motor de Marketing.
 */
export function felicitableHoy(s: { cumpleMmDd?: string | null; fechaNacimiento?: string | null }, hoy: string): boolean {
  if (!esCumpleEn(cumpleMesDia(s), hoy)) return false;
  const edad = edadParaFelicitar(s.fechaNacimiento, hoy);
  return edad !== null && edad >= EDAD_MINIMA_FELICITAR;
}

// Un cumpleaños al año. Mismo número que el CUMPLEANOS del motor de marketing,
// y dentro de la ventana de logs que carga el panel (330 días, supabase-data.ts).
const DIAS_ENTRE_FELICITACIONES = 300;

export interface AutomationCandidato {
  rule: AutomationRule;
  // Con reglas repetidas, el id que forma el del log si no es el de `rule`.
  idRegla?: string;
  // La mayoría de candidatos son sobre una socia concreta. CLASE_LLENA_RECURRENTE
  // es un insight de negocio (no va sobre ninguna socia en particular), así que
  // socio queda opcional — la UI ya trata socioNombre nulo como "Sistema".
  socio?: Socio;
  titulo: string;
  // Contenido YA LISTO para la clienta, dirigido a ella en segunda persona.
  // Solo se usa (y solo debe rellenarse) en accion:'ENVIAR_EMAIL' — el motor
  // lo manda TAL CUAL, sin pasar por IA ni por aprobación. Nunca debe
  // contener texto pensado para la propietaria.
  mensajeCliente?: string;
  // Nota INTERNA para la propietaria — habla DE la socia, no A ella (p.ej.
  // "Marta lleva 23 días sin venir. ¿Le ofrecemos un descuento?"). Se usa en
  // acciones con aprobación humana (OFRECER_DESCUENTO, COBRAR_RECIBO) y en
  // insights sin cliente asociado (NOTIFICAR_ADMIN). NUNCA debe enviarse tal
  // cual a una clienta — si la acción necesita texto para el cliente, se
  // redacta aparte (ver redactarConIA en lib/inngest/automatizaciones.ts).
  notaInterna?: string;
  proximaAccionEn: string | null;
  // ENVIAR_EMAIL se ejecuta solo (manda el email). COBRAR_RECIBO y
  // OFRECER_DESCUENTO requieren aprobación humana de un toque — nunca se
  // cobra ni se ofrece un descuento sin que alguien lo apruebe.
  accion: AccionAutomatica;
  reciboId?: string;
  // Datos que la redacción con IA necesita para personalizar el mensaje
  // final (ver app/api/ai/recomendacion/route.ts) — el motor nunca llama a
  // la IA él mismo, solo detecta la situación y deja los datos listos.
  contextoIA?: Record<string, string | number>;
  // Marca este candidato como parte de la señal "socia inactiva" (dedup
  // cruzado con INACTIVIDAD_30D del motor de marketing — ver
  // docs/marketing-solape-motores-diseno.md §2 y senales-inactividad.ts).
  // Lo lee lib/inngest/automatizaciones.ts para prefijar el `detalle` del
  // log con MARCA_INACTIVIDAD.
  marcaInactividad?: boolean;
  // I-5 (auditoría 19-ago): marca los ENVIAR_EMAIL de re-enganche
  // (AUSENCIA_DIAS/NUEVA_SOCIA sin aprobación humana) que son comerciales de
  // verdad — a diferencia de PAGO_PENDIENTE_DIAS/CLASE_MANANA/RENOVACION_COBRADA,
  // que son avisos de servicio sobre algo que ya existe (una deuda, una
  // clase reservada, un cobro), no una invitación a comprar. `procesarCandidato`
  // exige consentimiento vigente y añade enlace de baja SOLO cuando es true —
  // igual criterio LSSI que ya aplica el motor de marketing.
  comercial?: boolean;
}

export interface AutomationEngineInput {
  automationRules: AutomationRule[];
  automationLogs: AutomationLog[];
  // AU-3: índice "de por vida", sin ventana de tiempo — ver AutomationLogHistoricoIndice
  // en lib/types.ts. Solo lo consultan los dos checks de este motor que no tienen
  // NINGUNA cota temporal propia (BONO_SESIONES_BAJAS/NUEVA_SOCIA): `automationLogs`
  // llega acotado a una ventana (fetchCriticalStudioDataCon) y no basta para
  // saber si algo se propuso/avisó hace más tiempo que esa ventana.
  automationLogsHistorico: AutomationLogHistoricoIndice[];
  socios: Socio[];
  reservas: Reserva[];
  recibos: Recibo[];
  sesiones: Sesion[];
  tiposClase: TipoClase[];
  // Solo para BONO_SESIONES_BAJAS (cross-sell a plan ilimitado) y
  // RENOVACION_COBRADA (confirmar renovación + hito de fidelidad).
  suscripciones: Suscripcion[];
  planesTarifa: PlanTarifa[];
  // I-5: guard de consentimiento (art. 7.4 RGPD), mismo patrón exacto que ya
  // usa el motor de marketing (marketing-automation-engine.ts) — filas
  // crudas, no un Map ya construido por el llamador del cron (gotcha de
  // Inngest serializando Maps a `{}` en el replay).
  consentimientosMarketing: Map<string, string>;
  textoConsentimientoVigente: string;
  // P3.10: las reglas opcionales con su interruptor de servidor encendido para
  // ESTE estudio (lib/engines/reglas-opcionales.ts). Ausente = ninguna: una
  // regla CUMPLEANOS activa no hace nada sin él. Es la cerradura real; la
  // pantalla y el dispatcher solo ahorran.
  reglasOpcionalesEncendidas?: ReadonlySet<TriggerRule>;
}

/**
 * ¿Este recibo lo va a cobrar el sistema SOLO? Entonces «aún no consta tu pago» es falso o llega justo antes de que
 * se le cobre. Es la parte de `cobroDeReciboAlumna` (lib/billing/cobro-recibo-alumna.ts) que se ve desde el motor: un
 * reintento programado del dunning (solo un PENDIENTE sin la marca «sin reintentos») con un método guardado con el que
 * cobrar —con el mismo criterio que el dunning, `elegirMetodoCobro`—, o un cobro ya en marcha (pago abierto, datáfono).
 * Sin método guardado, el dunning no lo cobrará nunca: le toca pagarlo a ella y SÍ se le recuerda.
 */
export function loCobraElSistemaSolo(r: Recibo, socio: Socio): boolean {
  if (r.checkoutSessionId || r.cobroMostradorPi) return true;
  if (!r.proximoReintento || r.estado !== 'PENDIENTE' || r.trasCancelarCuota === 'SIN_REINTENTOS') return false;
  return elegirMetodoCobro({
    metodo_pago_preferido: socio.metodoPagoPreferido ?? null,
    stripe_payment_method_id: socio.stripePaymentMethodId ?? null,
    sepa_payment_method_id: socio.sepaPaymentMethodId ?? null,
    sepa_mandate_id: socio.sepaMandateId ?? null,
  }).ok;
}

/**
 * Reglas idénticas cuentan como una: la base no impide crearlas dos veces y,
 * como el dedupe va por id de regla, cada copia repetía el envío. Las que
 * difieren en ajustes, textos o pasos siguen siendo independientes. No se borra
 * ni se apaga ninguna.
 *
 *  · `representante`: por cada id, la copia que hace efecto (la encendida más antigua).
 *  · `idEstable`: la copia más antigua, encendida o no. Con él se forma el id del
 *    log (y la Idempotency-Key), para que no cambie al apagar una de las copias
 *    entre dos ejecuciones simultáneas.
 */
function agruparReglasIdenticas(reglas: AutomationRule[]) {
  const grupos = new Map<string, AutomationRule[]>();
  for (const r of [...reglas].sort((a, b) => (a.creadaEn ?? '').localeCompare(b.creadaEn ?? '') || a.id.localeCompare(b.id))) {
    const k = identidadRegla(r);
    grupos.set(k, [...(grupos.get(k) ?? []), r]);
  }
  const representante = new Map<string, string>();
  const idEstable = new Map<string, string>();
  for (const copias of grupos.values()) {
    const efectiva = copias.find(r => r.activa) ?? copias[0];
    for (const r of copias) representante.set(r.id, efectiva.id);
    idEstable.set(efectiva.id, copias[0].id);
  }
  return { representante, idEstable };
}

export function computeAutomationCandidatos(
  {
    automationRules, automationLogs, automationLogsHistorico, socios, reservas, recibos, sesiones, tiposClase, suscripciones, planesTarifa,
    consentimientosMarketing, textoConsentimientoVigente, reglasOpcionalesEncendidas,
  }: AutomationEngineInput,
  now: Date
): AutomationCandidato[] {
  const candidatos: AutomationCandidato[] = [];
  const opcionales = reglasOpcionalesEncendidas ?? new Set<TriggerRule>();
  // El día del ESTUDIO: entre las 00:00 y las 02:00 de Madrid, el de UTC es
  // todavía el anterior.
  const hoy = hoyEnEstudio(now);

  // ── Índices compartidos (P0-19) ────────────────────────────────────────────
  // El motor lo comparten el cron (500k tenants) y el botón "Ejecutar ahora".
  // Antes cada regla hacía .filter()/.sort()/.find()/.some() sobre las
  // colecciones completas por cada socia/recibo/sesión/candidato —
  // O(socios × reservas), O(recibos × socios), O(candidatos × logs). Aquí se
  // agregan una sola vez y las reglas consultan por Map/índice.
  const socioById = new Map(socios.map(s => [s.id, s]));
  const tipoById = new Map(tiposClase.map(t => [t.id, t]));

  const { representante, idEstable } = agruparReglasIdenticas(automationRules);
  // El historial de todas las copias es el de la que hace efecto.
  const claveLog = (ruleId: string | null, socioId: string | null | undefined) =>
    `${representante.get(ruleId ?? '') ?? ruleId}|${socioId ?? ''}`;

  // Logs indexados por (ruleId|socioId) para los dedupe .some() de cada regla.
  const logsPorRuleSocio = new Map<string, AutomationLog[]>();
  for (const l of automationLogs) {
    const k = claveLog(l.ruleId, l.socioId);
    const arr = logsPorRuleSocio.get(k);
    if (arr) arr.push(l); else logsPorRuleSocio.set(k, [l]);
  }
  const logsDe = (ruleId: string, socioId: string | null | undefined): AutomationLog[] =>
    logsPorRuleSocio.get(`${ruleId}|${socioId ?? ''}`) ?? [];

  // Índice "de por vida" (AU-3): mismo agrupado que logsPorRuleSocio pero sobre
  // el histórico COMPLETO, sin ventana. Solo lo usan los checks marcados abajo.
  const historicoPorRuleSocio = new Map<string, AutomationLogHistoricoIndice[]>();
  for (const l of automationLogsHistorico) {
    const k = claveLog(l.ruleId, l.socioId);
    const arr = historicoPorRuleSocio.get(k);
    if (arr) arr.push(l); else historicoPorRuleSocio.set(k, [l]);
  }
  const logsHistoricoDe = (ruleId: string, socioId: string | null | undefined): AutomationLogHistoricoIndice[] =>
    historicoPorRuleSocio.get(`${ruleId}|${socioId ?? ''}`) ?? [];

  // Última asistencia (día de la clase) por socia — para AUSENCIA_DIAS. Compartida
  // con marketing-automation-engine.ts (misma señal exacta, ver
  // lib/engines/senales-inactividad.ts).
  const ultimaAsistida = ultimaAsistidaPorSocio(reservas, sesiones);
  const sinAviso = ausenciasSinAviso(reservas, sesiones, now);

  // Plazas ocupadas por sesión (estado != CANCELADA) — para CLASE_LLENA_RECURRENTE.
  const ocupadasPorSesion = new Map<string, number>();
  for (const r of reservas) {
    if (r.estado === 'CANCELADA') continue;
    ocupadasPorSesion.set(r.sesionId, (ocupadasPorSesion.get(r.sesionId) ?? 0) + 1);
  }

  // Socias con AL MENOS una reserva alguna vez (cualquier estado) — para
  // NUEVA_SOCIA (seguimiento de onboarding).
  const socioTieneReserva = new Set(reservas.map(r => r.socioId));

  // Planes indexados por id — para BONO_SESIONES_BAJAS (cross-sell).
  const planById = new Map(planesTarifa.map(p => [p.id, p]));

  // CUMPLEANOS: una felicitación por alumna aunque el estudio tenga dos reglas
  // iguales (dos pestañas, o un INSERT a mano: la base no lo impide). Se mira el
  // historial de TODAS ellas y lo que ya sale en esta misma pasada.
  const reglasCumple = automationRules.filter(r => r.trigger === 'CUMPLEANOS').map(r => r.id);
  const felicitadasEnEstaPasada = new Set<string>();

  automationRules.filter(r => r.activa && representante.get(r.id) === r.id).forEach(rule => {
    if (rule.trigger === 'AUSENCIA_DIAS') {
      const diasUmbral = (rule.condicion.dias as number) ?? 7;
      // Paso intermedio: check-in humano, SIN oferta — pesca las razones
      // reales (lesión, viaje, horario) antes de asumir que hace falta un
      // descuento para que vuelva.
      const diasCheckin = (rule.condicion.diasCheckin as number) ?? 14;
      // A partir de este umbral (más alto, antes 21) ya no basta un check-in
      // — se propone una oferta de reactivación redactada por IA, y SIEMPRE
      // con aprobación humana antes de enviarse (nunca se regala un
      // descuento en automático). 25 en vez de 21 para dar margen a que el
      // check-in del paso anterior surta efecto antes de pasar a lo comercial.
      const diasCritico = (rule.condicion.diasCritico as number) ?? 25;
      const descuentoPct = (rule.condicion.descuentoPct as number) ?? 15;
      socios.filter(s => s.activo).forEach(socio => {
        const ultimaClase = ultimaAsistida.get(socio.id);
        if (!ultimaClase) return;
        const dias = Math.floor((now.getTime() - new Date(ultimaClase).getTime()) / 86400000);
        if (dias < diasUmbral) return;
        // Se detecta (Clientas en riesgo) y no se le escribe: ver ausenciasSinAviso.
        if (sinAviso.has(socio.id)) return;

        // Dedup por EPISODIO de ausencia, no "una vez en la vida de la
        // socia": solo cuentan avisos posteriores a su última asistencia
        // registrada. Si no, una socia que ya recibió la secuencia completa
        // una vez nunca volvería a recibir nada en una segunda racha de
        // ausencia meses después.
        const logsEpisodio = logsDe(rule.id, socio.id).filter(l => l.ejecutadoEn > ultimaClase);

        // Dedup CRUZADO con INACTIVIDAD_30D (motor de marketing): si esa
        // automatización ya le mandó algo por el mismo motivo en las últimas
        // 72h, no dispares también la secuencia clásica encima — ver
        // docs/marketing-solape-motores-diseno.md §2.
        if (huboAvisoInactividadReciente(automationLogs, socio.id, now)) return;

        if (dias >= diasCritico) {
          const yaOfrecido = logsEpisodio.some(
            l => l.accion === 'OFRECER_DESCUENTO' && l.resultado !== 'FALLIDO'
          );
          if (yaOfrecido) return;
          candidatos.push({
            rule, socio,
            titulo: '¿Le ofrecemos una vuelta con descuento?',
            notaInterna: `${socio.nombre} lleva ${dias} días sin venir. ¿Le enviamos una oferta del ${descuentoPct}% para que vuelva?`,
            proximaAccionEn: null,
            accion: 'OFRECER_DESCUENTO',
            contextoIA: { nombre: socio.nombre, diasSinVenir: dias, descuentoPct },
            marcaInactividad: true,
          });
          return;
        }

        if (dias >= diasCheckin) {
          const yaCheckin = logsEpisodio.some(l => l.detalle.includes('¿Todo bien por el estudio?'));
          if (yaCheckin) return;
          // I-5: comercial (re-enganche sin aprobación humana) — exige
          // consentimiento vigente, mismo criterio que el motor de marketing.
          if (!tieneConsentimientoMarketingVigente(consentimientosMarketing.get(socio.id), textoConsentimientoVigente)) return;
          candidatos.push({
            rule, socio,
            titulo: '¿Todo bien por el estudio?',
            mensajeCliente: mensajeDe(rule, 'ausencia_checkin', { nombre: socio.nombre }),
            proximaAccionEn: null,
            accion: 'ENVIAR_EMAIL',
            marcaInactividad: true,
            comercial: true,
          });
          return;
        }

        // A-11: dedup por lo que REALMENTE se escribe. Antes buscaba
        // resultado === 'ESPERANDO', un estado que ningún camino de ejecución
        // persiste (ambos escriben 'EJECUTADO') → el recordatorio se reenviaba
        // CADA DÍA (~14 días seguidos). Ahora se deduplica como OFRECER_DESCUENTO
        // y PAGO_PENDIENTE: por acción y salvo fallo (para reintentar tras un
        // FALLIDO), y solo dentro del episodio actual (ver logsEpisodio arriba).
        const alreadyLogged = logsEpisodio.some(
          l => l.accion === 'ENVIAR_EMAIL' && l.resultado !== 'FALLIDO',
        );
        if (alreadyLogged) return;
        // I-5: comercial — mismo guard que arriba.
        if (!tieneConsentimientoMarketingVigente(consentimientosMarketing.get(socio.id), textoConsentimientoVigente)) return;
        candidatos.push({
          rule, socio,
          titulo: 'Te echamos de menos',
          mensajeCliente: mensajeDe(rule, 'ausencia_recordatorio', { nombre: socio.nombre, dias }),
          proximaAccionEn: new Date(now.getTime() + 48 * 3600000).toISOString(),
          accion: 'ENVIAR_EMAIL',
          marcaInactividad: true,
          comercial: true,
        });
      });
    }

    if (rule.trigger === 'PAGO_MENSUAL_DIA_10') {
      // Desde el día 10 del mes del estudio, y sobre recibos pendientes de
      // cuotas mensuales de este mes o anteriores. No se ata al día de alta o
      // renovación del plan (el estudio cobra del 1 al 10), ni crea/modifica
      // recibos, vencimientos, precios o permisos de reserva.
      if (Number(hoy.slice(8, 10)) < 10) return;
      const cuotasMensuales = new Set(suscripciones
        .filter(s => s.estado === 'ACTIVA')
        .filter(s => planById.get(s.planId)?.tipo === 'MENSUAL')
        .map(s => s.id));
      const pendientes = recibos.filter(r => r.estado === 'PENDIENTE'
        && !!r.socioId && !!r.suscripcionId && cuotasMensuales.has(r.suscripcionId)
        && r.fechaVencimiento.slice(0, 7) <= hoy.slice(0, 7));
      const porSocia = new Map<string, Recibo[]>();
      for (const recibo of pendientes) {
        const filas = porSocia.get(recibo.socioId!) ?? [];
        filas.push(recibo);
        porSocia.set(recibo.socioId!, filas);
      }
      for (const [socioId, todas] of porSocia) {
        const socio = socioById.get(socioId);
        if (!socio || socio.activo === false) continue;
        // Lo que va a cobrar el sistema solo no se le recuerda (ver `loCobraElSistemaSolo`).
        const filas = todas.filter(r => !loCobraElSistemaSolo(r, socio));
        if (filas.length === 0) continue;
        const yaAvisadaEsteMes = logsDe(rule.id, socioId).some(l =>
          l.accion === 'ENVIAR_PUSH' && l.resultado !== 'FALLIDO' && l.ejecutadoEn.slice(0, 7) === hoy.slice(0, 7));
        if (yaAvisadaEsteMes) continue;
        const ultimoRecibo = filas.sort((a, b) => b.fechaVencimiento.localeCompare(a.fechaVencimiento))[0];
        candidatos.push({
          rule, socio, titulo: 'Recordatorio de cuota mensual',
          notaInterna: `Recordatorio mensual del ${hoy}: ${filas.length} cuota(s) mensual(es) pendiente(s).`,
          proximaAccionEn: null, accion: 'ENVIAR_PUSH', reciboId: ultimoRecibo.id,
        });
      }
    }

    if (rule.trigger === 'PAGO_PENDIENTE_DIAS') {
      const diasUmbral = (rule.condicion.dias as number) ?? 3;
      // Escalada: aviso → segundo aviso → si sigue sin tarjeta y sin
      // resolverse, deja de mandar emails automáticos (ya no aportan) y pide
      // contacto manual en vez de insistir indefinidamente.
      const diasSegundo = (rule.condicion.diasSegundo as number) ?? 8;
      const diasEscalada = (rule.condicion.diasEscalada as number) ?? 15;
      recibos.filter(r => r.estado === 'PENDIENTE').forEach(recibo => {
        const dias = Math.floor((now.getTime() - new Date(recibo.fechaVencimiento).getTime()) / 86400000);
        if (dias < diasUmbral) return;
        const socio = recibo.socioId ? socioById.get(recibo.socioId) : undefined;
        if (!socio) return;

        // Dedup por RECIBO concreto (no por socia): una socia puede tener
        // varios recibos pendientes en momentos distintos de su vida, cada
        // uno con su propia escalada.
        const logsRecibo = logsDe(rule.id, socio.id).filter(l => l.reciboId === recibo.id);

        // Si ya hay tarjeta guardada, proponemos cobrar directamente en vez
        // de solo recordar por email — pero SIEMPRE con aprobación humana de
        // un toque (resultado PENDIENTE_ADMIN), nunca se cobra en automático.
        if (socio.stripeCustomerId && socio.stripePaymentMethodId) {
          const yaPropuesto = logsRecibo.some(l => l.accion === 'COBRAR_RECIBO' && l.resultado !== 'FALLIDO');
          if (yaPropuesto) return;
          candidatos.push({
            rule, socio,
            titulo: '¿Cobramos el pago pendiente?',
            notaInterna: `${socio.nombre} tiene ${recibo.importe}€ pendientes (${recibo.concepto}) desde hace ${dias} días. Hay tarjeta guardada: ¿lo cobramos ahora?`,
            proximaAccionEn: null,
            accion: 'COBRAR_RECIBO',
            reciboId: recibo.id,
          });
          return;
        }

        if (dias >= diasEscalada) {
          // `&& resultado !== 'FALLIDO'` como en COBRAR_RECIBO (:223),
          // OFRECER_DESCUENTO (:153) y PROPONER_PLAN (:403). Sin él, un log
          // fallido contaba como "ya escalado" y mataba el aviso para siempre:
          // el bug de procesarCandidato que guardaba estos NOTIFICAR_ADMIN como
          // FALLIDO se auto-blindaba, y arreglarlo no habría regenerado ni uno.
          const yaEscalado = logsRecibo.some(l => l.accion === 'NOTIFICAR_ADMIN' && l.resultado !== 'FALLIDO');
          if (yaEscalado) return;
          candidatos.push({
            rule, socio,
            titulo: 'Pago pendiente sin resolver',
            notaInterna: `${socio.nombre} lleva ${dias} días sin pagar ${recibo.importe}€ (${recibo.concepto}) y no tiene tarjeta guardada. Ya se han mandado los avisos automáticos: conviene contactarla a mano.`,
            proximaAccionEn: null,
            accion: 'NOTIFICAR_ADMIN',
            reciboId: recibo.id,
          });
          return;
        }

        if (dias >= diasSegundo) {
          const yaSegundo = logsRecibo.some(l => l.detalle.includes('Segundo aviso: pago pendiente'));
          if (yaSegundo) return;
          candidatos.push({
            rule, socio,
            titulo: 'Segundo aviso: pago pendiente',
            mensajeCliente: mensajeDe(rule, 'pago_segundo_aviso', { nombre: socio.nombre, importe: recibo.importe, concepto: recibo.concepto, dias }),
            proximaAccionEn: null,
            accion: 'ENVIAR_EMAIL',
            reciboId: recibo.id,
          });
          return;
        }

        const yaPrimero = logsRecibo.some(l => l.detalle.includes('Tienes un pago pendiente'));
        if (yaPrimero) return;
        candidatos.push({
          rule, socio,
          titulo: 'Tienes un pago pendiente',
          mensajeCliente: mensajeDe(rule, 'pago_primer_aviso', { nombre: socio.nombre, importe: recibo.importe, concepto: recibo.concepto, dias }),
          proximaAccionEn: new Date(now.getTime() + 72 * 3600000).toISOString(),
          accion: 'ENVIAR_EMAIL',
          reciboId: recibo.id,
        });
      });
    }

    if (rule.trigger === 'CLASE_MANANA') {
      // Mañana y hoy en Madrid, no en UTC (retirado de la oferta, pero corre si
      // alguien lo tuviera encendido): con UTC, a las 00:30 «mañana» era hoy.
      const mananaStr = masDias(hoyEnEstudio(now), 1);
      sesiones
        .filter(s => hoyEnEstudio(new Date(s.inicio)) === mananaStr && !s.cancelada)
        .forEach(sesion => {
          const tipo = tipoById.get(sesion.tipoClaseId);
          const hora = new Date(sesion.inicio).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: TZ_ESTUDIO });
          const hoyStr = hoyEnEstudio(now);
          reservas
            .filter(r => r.sesionId === sesion.id && r.estado === 'CONFIRMADA')
            .forEach(reserva => {
              const socio = socioById.get(reserva.socioId);
              if (!socio) return;
              const alreadyLogged = logsDe(rule.id, socio.id).some(l => hoyEnEstudio(new Date(l.ejecutadoEn)) === hoyStr);
              if (alreadyLogged) return;
              // WhatsApp tiene muchísima mejor tasa de lectura a tiempo que
              // el email para un "mañana a las X" — se usa si hay teléfono,
              // con email como alternativa cuando no.
              candidatos.push({
                rule, socio,
                titulo: 'Recordatorio: tu clase es mañana',
                mensajeCliente: mensajeDe(rule, 'recordatorio_clase', { nombre: socio.nombre, clase: tipo?.nombre ?? 'pilates', hora }),
                proximaAccionEn: null,
                accion: socio.telefono ? 'ENVIAR_WHATSAPP' : 'ENVIAR_EMAIL',
              });
            });
        });
    }

    if (rule.trigger === 'CLASE_LLENA_RECURRENTE') {
      const semanasConsecutivas = (rule.condicion.semanasConsecutivas as number) ?? 3;
      const ocupacionMinima = (rule.condicion.ocupacionMinima as number) ?? 0.95;

      // Agrupa sesiones YA celebradas por franja recurrente (mismo día de la
      // semana + misma hora + mismo tipo de clase) para ver si esa franja
      // lleva llena N semanas seguidas. P0-19: se acota a una ventana reciente
      // (las N últimas ocurrencias de una franja semanal caben en ~N semanas),
      // en vez de recorrer TODO el histórico de la vida del estudio.
      const ventanaMs = (semanasConsecutivas + 3) * 7 * 86400000;
      const desde = now.getTime() - ventanaMs;
      const grupos = new Map<string, Sesion[]>();
      sesiones
        .filter(s => {
          if (s.cancelada) return false;
          const t = new Date(s.inicio).getTime();
          return t <= now.getTime() && t >= desde;
        })
        .forEach(s => {
          const inicio = new Date(s.inicio);
          const clave = `${inicio.getDay()}-${inicio.getHours()}:${String(inicio.getMinutes()).padStart(2, '0')}-${s.tipoClaseId}`;
          const grupo = grupos.get(clave) ?? [];
          grupo.push(s);
          grupos.set(clave, grupo);
        });

      grupos.forEach((grupoSesiones, clave) => {
        const ordenadas = [...grupoSesiones].sort((a, b) => b.inicio.localeCompare(a.inicio)).slice(0, semanasConsecutivas);
        if (ordenadas.length < semanasConsecutivas) return;
        const siempreLlena = ordenadas.every(s => {
          if (s.aforoMaximo <= 0) return false;
          const ocupadas = ocupadasPorSesion.get(s.id) ?? 0;
          return ocupadas / s.aforoMaximo >= ocupacionMinima;
        });
        if (!siempreLlena) return;

        // No repetir el mismo aviso cada vez que se ejecuta — solo una vez
        // cada 2 semanas por franja, usando la clave como parte del detalle.
        // Los logs de esta regla no van sobre una socia (NOTIFICAR_ADMIN), así
        // que se indexan bajo socioId nulo.
        const yaAvisado = logsDe(rule.id, null).some(
          l => l.detalle.includes(`[${clave}]`) &&
               (now.getTime() - new Date(l.ejecutadoEn).getTime()) < 14 * 86400000
        );
        if (yaAvisado) return;

        const referencia = ordenadas[0];
        const tipo = tipoById.get(referencia.tipoClaseId);
        const inicioRef = new Date(referencia.inicio);
        const diaSemana = inicioRef.toLocaleDateString('es-ES', { weekday: 'long' });
        const hora = inicioRef.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

        candidatos.push({
          rule,
          titulo: 'Clase con demanda sostenida',
          notaInterna: `[${clave}] Las clases de ${tipo?.nombre ?? 'pilates'} de los ${diaSemana} a las ${hora} llevan ${ordenadas.length} semanas seguidas casi llenas. Valora abrir otra sesión en ese horario.`,
          proximaAccionEn: null,
          accion: 'NOTIFICAR_ADMIN',
          contextoIA: { tipoClase: tipo?.nombre ?? 'pilates', diaSemana, hora, semanas: ordenadas.length },
        });
      });
    }

    // Cross-sell a plan ilimitado: la socia lleva `comprasSeguidas` bonos del
    // MISMO plan seguidos y va a tener que comprar otro — puede que un plan
    // mensual le salga mejor. SIEMPRE con aprobación humana (implica una
    // propuesta comercial con precios concretos), nunca se cambia el plan
    // de nadie en automático.
    if (rule.trigger === 'BONO_SESIONES_BAJAS') {
      const comprasSeguidasUmbral = (rule.condicion.comprasSeguidas as number) ?? 3;
      const suscripcionesPorSocio = new Map<string, Suscripcion[]>();
      for (const s of suscripciones) {
        const arr = suscripcionesPorSocio.get(s.socioId) ?? [];
        arr.push(s);
        suscripcionesPorSocio.set(s.socioId, arr);
      }
      const planesMensuales = planesTarifa
        .filter(p => p.activo && p.tipo === 'MENSUAL')
        .sort((a, b) => a.precio - b.precio);
      if (planesMensuales.length === 0) return; // nada que proponer sin un plan ilimitado en la casa

      suscripcionesPorSocio.forEach((subsSocio, socioId) => {
        const socio = socioById.get(socioId);
        if (!socio?.activo) return;
        const ordenadas = [...subsSocio].sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio));
        const actual = ordenadas[0];
        if (!actual || actual.estado !== 'ACTIVA') return;
        if (actual.sesionesRestantes === null || actual.sesionesRestantes > 1) return;
        const plan = planById.get(actual.planId);
        if (!plan || plan.tipo !== 'BONO') return;

        const ultimasN = ordenadas.slice(0, comprasSeguidasUmbral);
        if (ultimasN.length < comprasSeguidasUmbral) return;
        if (!ultimasN.every(s => s.planId === actual.planId)) return;

        // AU-3: sin ventana propia — "propuesto alguna vez", nunca "en los últimos N días".
        const yaPropuesto = logsHistoricoDe(rule.id, socioId).some(l => l.accion === 'PROPONER_PLAN' && l.resultado !== 'FALLIDO');
        if (yaPropuesto) return;

        const planSugerido = planesMensuales[0];
        candidatos.push({
          rule, socio,
          titulo: '¿Le proponemos pasarse a un plan ilimitado?',
          notaInterna: `${socio.nombre} ha comprado el bono "${plan.nombre}" ${ultimasN.length} veces seguidas. Con su ritmo, el plan ${planSugerido.nombre} (${planSugerido.precio}€/mes) puede salirle mejor que seguir comprando bonos sueltos. ¿Se lo proponemos?`,
          proximaAccionEn: null,
          accion: 'PROPONER_PLAN',
          contextoIA: { nombre: socio.nombre, planActual: plan.nombre, planSugerido: planSugerido.nombre, precioSugerido: planSugerido.precio },
        });
      });
    }

    // Seguimiento de onboarding: la bienvenida del día 0 la manda el motor de
    // marketing (NUEVA_ALTA) — esto cubre lo que falta después, la ventana
    // donde más se pierde a una socia nueva sin que nadie se entere.
    if (rule.trigger === 'NUEVA_SOCIA') {
      const diasSinReservar = (rule.condicion.diasSinReservar as number) ?? 2;
      const diasSinAsistir = (rule.condicion.diasSinAsistir as number) ?? 10;
      // Quien viene de otra plataforma no es nueva: conserva su fecha de alta de allí, y
      // al importarla se avisaba de golpe de toda la que no trajera asistencias.
      socios.filter(s => s.activo && !tieneHistorialPrevio(s)).forEach(socio => {
        const diasDesdeAlta = Math.floor((now.getTime() - new Date(socio.fechaAlta).getTime()) / 86400000);
        if (diasDesdeAlta < diasSinReservar) return;

        const tieneAsistencia = ultimaAsistida.has(socio.id);
        if (!tieneAsistencia && diasDesdeAlta >= diasSinAsistir) {
          // Mismo `resultado !== 'FALLIDO'` que el ENVIAR_EMAIL de esta misma
          // regla justo debajo: un aviso que falló debe poder reintentarse.
          // AU-3: sin ventana propia — "avisado alguna vez".
          const yaAvisado = logsHistoricoDe(rule.id, socio.id).some(l => l.accion === 'NOTIFICAR_ADMIN' && l.resultado !== 'FALLIDO');
          if (yaAvisado) return;
          candidatos.push({
            rule, socio,
            titulo: 'Cliente nuevo sin actividad',
            notaInterna: `${socio.nombre} se dio de alta hace ${diasDesdeAlta} días y todavía no ha venido a ninguna clase. Puede valer la pena una llamada antes de que se enfríe.`,
            proximaAccionEn: null,
            accion: 'NOTIFICAR_ADMIN',
          });
          return;
        }

        if (!socioTieneReserva.has(socio.id) && diasDesdeAlta >= diasSinReservar) {
          // AU-3: sin ventana propia — "avisado alguna vez".
          const yaAvisado = logsHistoricoDe(rule.id, socio.id).some(l => l.accion === 'ENVIAR_EMAIL' && l.resultado !== 'FALLIDO');
          if (yaAvisado) return;
          // I-5: comercial — mismo guard que AUSENCIA_DIAS.
          if (!tieneConsentimientoMarketingVigente(consentimientosMarketing.get(socio.id), textoConsentimientoVigente)) return;
          candidatos.push({
            rule, socio,
            titulo: '¿Ya has visto los horarios?',
            mensajeCliente: mensajeDe(rule, 'nueva_sin_reservar', { nombre: socio.nombre }),
            proximaAccionEn: null,
            accion: 'ENVIAR_EMAIL',
            comercial: true,
          });
        }
      });
    }

    // Confirmación automática de una renovación cobrada — hoy el recibo solo
    // se manda por email si alguien lo dispara a mano, nunca en automático al
    // cobrarse una recurrencia. Bajo riesgo (puramente informativo): se manda
    // sin aprobación, a diferencia de las acciones comerciales de arriba.
    if (rule.trigger === 'RENOVACION_COBRADA') {
      const hitoMeses = (rule.condicion.hitoMeses as number) ?? 6;
      // Ventana de recencia (auditoría 2026-07-29, hallazgo I-1): a diferencia
      // de AUSENCIA_DIAS/PAGO_PENDIENTE_DIAS (acotadas por su propia condición
      // — días sin venir, días de retraso), aquí el único filtro era
      // `estado === 'COBRADO'`, sin fecha. La primera vez que un estudio
      // activaba esta regla, mandaba "Renovación confirmada" por CADA recibo
      // cobrado de toda su historia. 3 días de margen sobre el cron diario
      // (0 7 * * *) cubre un día de cron perdido sin reabrir el histórico.
      const diasRecencia = 3;
      recibos
        .filter(r =>
          // Solo una RENOVACIÓN (`es_renovacion`): una venta (bono, clase suelta, plaza
          // fija, alta) también lleva suscripción, y de ella ya sale «Pago confirmado».
          // Sin esta condición, 476 de 484 correos de este tipo en 30 días eran ventas,
          // más de la mitad de la cuota mensual de Resend (24-nov-2026).
          r.estado === 'COBRADO' && r.suscripcionId && r.esRenovacion === true && r.fechaCobro &&
          (now.getTime() - new Date(r.fechaCobro).getTime()) < diasRecencia * 86400000,
        )
        .forEach(recibo => {
          const socio = recibo.socioId ? socioById.get(recibo.socioId) : undefined;
          if (!socio) return;
          const yaAvisado = logsDe(rule.id, socio.id).some(l => l.reciboId === recibo.id);
          if (yaAvisado) return;

          const mesesAntiguedad = Math.floor(
            (now.getTime() - new Date(socio.fechaAlta).getTime()) / (30 * 86400000)
          );
          const esHito = hitoMeses > 0 && mesesAntiguedad > 0 && mesesAntiguedad % hitoMeses === 0;
          const cierre = esHito
            ? ` Y hoy además cumples ${mesesAntiguedad} meses con nosotros: ¡gracias por tu confianza!`
            : '';

          candidatos.push({
            rule, socio,
            titulo: 'Renovación confirmada',
            mensajeCliente: mensajeDe(rule, 'renovacion_confirmada', { nombre: socio.nombre, concepto: recibo.concepto, importe: recibo.importe, cierre }),
            proximaAccionEn: null,
            accion: 'ENVIAR_EMAIL',
            reciboId: recibo.id,
          });
        });
    }

    // P3.10 · Felicitar el cumpleaños, el día que cumple en Madrid. Comercial:
    // consentimiento de novedades vigente y enlace de baja. No regala nada.
    if (rule.trigger === 'CUMPLEANOS' && opcionales.has('CUMPLEANOS')) {
      socios.filter(s => s.activo && s.email).forEach(socio => {
        if (!felicitableHoy(socio, hoy)) return;
        // Una vez al año, no una vez al día: el id del log lleva el día de UTC,
        // así que «Ejecutar ahora» a las 00:30 de Madrid y el cron de las 07:00
        // UTC darían dos ids distintos para la misma felicitación.
        const yaFelicitada = felicitadasEnEstaPasada.has(socio.id) || reglasCumple.some(id => logsDe(id, socio.id).some(l =>
          l.accion === 'ENVIAR_EMAIL' && l.resultado !== 'FALLIDO' &&
          now.getTime() - new Date(l.ejecutadoEn).getTime() < DIAS_ENTRE_FELICITACIONES * 86400000,
        ));
        if (yaFelicitada) return;
        if (!tieneConsentimientoMarketingVigente(consentimientosMarketing.get(socio.id), textoConsentimientoVigente)) return;
        felicitadasEnEstaPasada.add(socio.id);
        candidatos.push({
          rule, socio,
          titulo: '¡Feliz cumpleaños!',
          mensajeCliente: mensajeDe(rule, 'cumpleanos', { nombre: socio.nombre }),
          proximaAccionEn: null,
          accion: 'ENVIAR_EMAIL',
          comercial: true,
        });
      });
    }

    // La cadena de arriba son `if` independientes sin `else`, y la columna
    // automation_rules.trigger es `text` libre (0000_base.sql:364) que el mapper
    // deja pasar con un `as AutomationRule` sin validar. Un trigger que no
    // coincida con ninguno produce una regla que la UI muestra encendida y que
    // no hace absolutamente nada, sin error ni aviso — así vivió años
    // SUSCRIPCION_EXPIRA_DIAS. Que al menos se entere alguien.
    if (!TRIGGERS_IMPLEMENTADOS.has(rule.trigger)) {
      Sentry.captureMessage(`[automation-engine] trigger sin implementar: ${rule.trigger}`, {
        level: 'warning',
        tags: { trigger: rule.trigger, studioId: rule.studioId },
        extra: { ruleId: rule.id, nombre: rule.nombre },
      });
    }
  });

  return candidatos.map(c => {
    const estable = idEstable.get(c.rule.id);
    return estable && estable !== c.rule.id ? { ...c, idRegla: estable } : c;
  });
}
