// Confirmación por riesgo de plantón — "opción 2" del no-show (lib/no-show.ts,
// R4). En vez de solo recordar, se pide confirmación a quien tiene riesgo ALTO
// y, si no responde a tiempo, se libera su plaza a la lista de espera. Mismo
// patrón dispatcher→fan-out→steps idempotentes que valoraciones.ts/dunning.
//
// TRES fases, dos cadencias:
//  - ASK (víspera, banda ancha 20-30h): el riesgo se calcula con el snapshot
//    completo del estudio (misma fuente que R4) — caro, así que corre poco (2x/día).
//  - RECORDATORIO (a mitad de camino, 10-14h) y CORTE (cada 4 h): ya no hay
//    nada que calcular, solo mirar si respondió — barato, y cuanto más ajustado
//    el barrido, más fiel es la ventana elegida. Van en el MISMO worker de
//    cadencia rápida porque comparten el mismo perfil (consulta directa, sin
//    snapshot). El recordatorio existe porque, probando en vivo, un solo email
//    perdido en la bandeja se convertía en una cancelación real de alguien que
//    sí pensaba venir — antes de rendirse, se vuelve a avisar (mismo principio
//    que el motor de escalado de sustituciones).
import { hoyEnEstudio } from '@/lib/utils';
import { encolarTardios, retirado } from '@/lib/cola/producir';
import { limpiarTexto } from '@/lib/sentry-scrub';
import { inngest, EVENTS, enviarFanOutEnLotes } from './client';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { construirSnapshot } from '@/lib/decision/snapshot';
import { construirIndices, riesgoNoShowDeSocio } from '@/lib/decision/senales';
import {
  VENTANA_ASK_HORAS_MIN, VENTANA_ASK_HORAS_MAX, VENTANA_RECORDATORIO_HORAS_MIN, VENTANA_RECORDATORIO_HORAS_MAX,
  CUTOFF_HORAS_ANTES, horasHasta, enVentanaDeAviso, tocaRecordar, pasoElCorte,
} from '@/lib/confirmacion-riesgo/logica';
import { firmarTokenConfirmacion } from '@/lib/confirmacion-riesgo/token';
import {
  enviarEmailPedirConfirmacion, enviarEmailRecordatorioConfirmacion, enviarEmailPlazaLiberada,
} from '@/lib/confirmacion-riesgo/email';
import { ejecutarCancelacionReserva } from '@/lib/db/supabase-data-admin';
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estaProtegido, estaRetenido, hayProtegidos, modoColaConfirmacion, ticks, type Manejador, type Paso } from '@/lib/cola/cola';
import { almacenSupabase } from '@/lib/cola/supabase';
import { fechaLargaEstudio, horaEstudio } from '@/lib/utils';
import { resolverMarcaEstudio } from '@/lib/emails/plantillas-server';
import { marcaCorreoDesde } from '@/lib/emails/estudio/marca-correo';
import { appUrl } from '@/lib/app-url';

function cuandoTexto(inicio: string): string {
  const d = new Date(inicio);
  const fecha = fechaLargaEstudio(d);
  const hora = horaEstudio(d);
  return `${fecha.charAt(0).toUpperCase()}${fecha.slice(1)} · ${hora}`;
}

// Datos de socia+clase+estudio para los dos emails de este módulo. Consulta
// propia (en vez de la privada de lib/supabase-data.ts) para no ensanchar el
// export surface del god-file por un helper de formato.
async function datosParaEmail(admin: SupabaseClient, studioId: string, socioId: string, sesionId: string) {
  const [{ data: socia }, { data: ses }, studio] = await Promise.all([
    admin.from('socios').select('nombre, email').eq('id', socioId).eq('studio_id', studioId).maybeSingle(),
    admin.from('sesiones').select('inicio, tipo_clase_id').eq('id', sesionId).eq('studio_id', studioId).maybeSingle(),
    // La marca del correo sale de un solo sitio, no de un `select` a mano: así
    // el pie con la dirección, el lema y los canales del estudio salen igual
    // aquí que en la confirmación de reserva. Cuesta dos consultas más por
    // fila (las tres de `resolverMarcaEstudio` van en paralelo), y a cambio
    // desaparece la tercera copia del mapeo de marca de este repo.
    resolverMarcaEstudio(studioId),
  ]);
  if (!socia?.email || !ses) return null;
  const { data: tipo } = ses.tipo_clase_id
    ? await admin.from('tipos_clase').select('nombre').eq('id', ses.tipo_clase_id).maybeSingle()
    : { data: null };
  return {
    socioNombre: socia.nombre as string,
    socioEmail: socia.email as string,
    claseNombre: (tipo?.nombre as string) ?? 'Clase',
    cuando: cuandoTexto(ses.inicio as string),
    marca: marcaCorreoDesde(studio, 'Tu estudio'),
    replyTo: studio.replyTo,
  };
}

export const COLA_CONFIRMACION_ASK = 'confirmacion-ask';
export const COLA_CONFIRMACION_CORTE = 'confirmacion-corte';
const CONCURRENCIA_ASK = 3;

// ═══ ASK — pedir confirmación (víspera de clase) ════════════════════════════

// Estudios con alguna reserva que el aviso vaya a mirar.
async function estudiosConAvisoPendiente(nowISO: string): Promise<{ nowISO: string; studios: { id: string }[] }> {
  const now = new Date(nowISO);
  // `suspendido_en`: un estudio suspendido no debe seguir pidiendo
  // confirmación de riesgo de plantón a sus socias.
  // Paginado: PostgREST corta a 1.000 filas en silencio.
  const { data, error } = await fetchAllRows<{ id: string }>(
    '(global)', 'studios',
    (from, to) => requireSupabaseAdmin().from('studios').select('id')
      .eq('pedir_confirmacion_riesgo', true).is('suspendido_en', null).order('id').range(from, to),
  );
  if (error) throw new Error(error.message);
  if (data.length === 0) return { nowISO, studios: data };

  // Solo abre evento para los estudios con alguna reserva que el worker vaya
  // a mirar: la misma consulta que su step `candidatas`, y el mismo
  // `enVentanaDeAviso`, para todos los estudios a la vez. Un estudio sin
  // candidatas gastaba un run y un step dos veces al día para no hacer nada.
  const admin = requireSupabaseAdmin();
  const desde = new Date(now.getTime() + (VENTANA_ASK_HORAS_MIN - 2) * 3600_000).toISOString();
  const hasta = new Date(now.getTime() + (VENTANA_ASK_HORAS_MAX + 2) * 3600_000).toISOString();
  const { data: sesiones, error: errSes } = await fetchAllRows<{ id: string; inicio: string }>(
    '(global)', 'sesiones',
    (from, to) => admin.from('sesiones').select('id, inicio')
      .in('studio_id', data.map(s => s.id)).eq('cancelada', false)
      .gte('inicio', desde).lte('inicio', hasta).order('id').range(from, to),
  );
  if (errSes) throw new Error(errSes.message);
  const inicioPorSesion = new Map(sesiones.map(s => [s.id, s.inicio]));
  if (inicioPorSesion.size === 0) return { nowISO, studios: [] as { id: string }[] };

  const { data: reservas, error: errRes } = await fetchAllRows<{ studio_id: string; socio_id: string | null; sesion_id: string }>(
    '(global)', 'reservas',
    (from, to) => admin.from('reservas').select('studio_id, socio_id, sesion_id')
      .eq('estado', 'CONFIRMADA')
      .is('confirmacion_pedida_en', null)
      .in('sesion_id', Array.from(inicioPorSesion.keys())).order('id').range(from, to),
  );
  if (errRes) throw new Error(errRes.message);
  const conCandidatas = new Set(reservas
    .filter(r => r.socio_id && inicioPorSesion.has(r.sesion_id)
      && enVentanaDeAviso(horasHasta(inicioPorSesion.get(r.sesion_id)!, now)))
    .map(r => r.studio_id));
  return { nowISO, studios: data.filter(s => conCandidatas.has(s.id)) };
}

// Cron a las 06:45 y 18:45 — desplazado de decision (06:30/14:30), dunning
// (08:30) y valoraciones (:15 cada 6h) para no competir por el mismo minuto.
export const confirmacionRiesgoAskDispatcher = inngest.createFunction(
  { id: 'confirmacion-riesgo-ask-dispatcher', triggers: [{ cron: '45 6,18 * * *' }] },
  async ({ step }) => {
    const modo = modoColaConfirmacion();
    if (modo === 'on') {
      // Ni la lista de estudios sale del paso: solo el número.
      const r = await step.run('encolar-avisos', async () => {
        try {
          const { nowISO, studios } = await estudiosConAvisoPendiente(new Date().toISOString());
          return { estudios: await encolar(COLA_CONFIRMACION_ASK, studios, nowISO) };
        } catch (err) {
          Sentry.captureException(err, { tags: { area: 'cola' } });
          throw new Error('cola_no_disponible');
        }
      });
      // También sin nada nuevo: despierta lo que quedara a la espera.
      await step.sendEvent('despertar-cola', ticks(CONCURRENCIA_ASK));
      return r;
    }
    if (hayProtegidos()) {
      await step.run('encolar-protegidos', async () => {
        try {
          const { nowISO, studios } = await estudiosConAvisoPendiente(new Date().toISOString());
          const dia = hoyEnEstudio(new Date(nowISO));
          return await encolar(COLA_CONFIRMACION_ASK, studios.filter(s => estaProtegido(s.id, dia) && !estaRetenido(s.id)), nowISO);
        } catch (err) {
          // Que no deje sin reparto a los demás: lo recoge la pasada siguiente.
          Sentry.captureException(err, { tags: { area: 'cola' } });
          return 0;
        }
      });
    }
    if (modo === 'drenar' || hayProtegidos()) await step.sendEvent('despertar-cola', ticks(CONCURRENCIA_ASK));
    // La hora va dentro del step de la lista (un step menos por tic). Id nuevo a
    // propósito: devuelve otra forma, y con el id viejo una ejecución a medias
    // durante un despliegue recuperaría el array guardado y el fan-out fallaría.
    const { nowISO, studios } = await step.run('list-studios-con-hora', async () => {
      const r = await estudiosConAvisoPendiente(new Date().toISOString());
      const dia = hoyEnEstudio(new Date(r.nowISO));
      return { nowISO: r.nowISO, studios: r.studios.filter(s => !estaProtegido(s.id, dia)) };
    });
    const hoy = hoyEnEstudio(new Date());
    await enviarFanOutEnLotes(step, 'fan-out-confirmacion-ask', EVENTS.CONFIRMACION_RIESGO_ASK_ESTUDIO, studios, (s: { id: string }) => ({ studioId: s.id, nowISO }), s => !estaProtegido(s.id, hoy));
    const tardios = studios.filter(s => estaProtegido(s.id, hoy) && !estaRetenido(s.id));
    if (tardios.length) await encolarTardios(step, () => encolar(COLA_CONFIRMACION_ASK, tardios, new Date().toISOString()));
    return { estudios: studios.length, ejecutadoEn: nowISO };
  },
);

export const procesarConfirmacionAskEstudio = inngest.createFunction(
  { id: 'confirmacion-riesgo-ask-estudio', triggers: [{ event: EVENTS.CONFIRMACION_RIESGO_ASK_ESTUDIO }], concurrency: { limit: CONCURRENCIA_ASK }, retries: 3 },
  async (ctx) => {
    const { event, step } = ctx;
    const { studioId, nowISO } = event.data as { studioId: string; nowISO: string };
    if (retirado(ctx, studioId)) return { retirado: 1 };
    return pedirConfirmacionesDeEstudio(step as unknown as Paso, studioId, nowISO);
  },
);

// El aviso, igual para los dos transportes: solo cambia quién guarda cada paso.
async function pedirConfirmacionesDeEstudio(step: Paso, studioId: string, nowISO: string, yaNoToca: YaNoToca = siempreToca) {
    const now = new Date(nowISO);

    // Reservas CONFIRMADA de clases cerca de la ventana de aviso, sin pedir aún.
    // El filtro SQL es un PRE-filtro amplio por eficiencia (no traer toda la
    // tabla) — la decisión real de si toca pedir confirmación la toma
    // `enVentanaDeAviso` en JS más abajo, sobre `sesion.inicio` exacto. Repetir
    // el umbral solo en SQL sin que nadie lo aplique de verdad es el mismo
    // error que tenía R4 con `noShow30d` antes del PR #210 — aquí no se repite.
    const candidatas = await step.run('candidatas', async () => {
      const admin = requireSupabaseAdmin();
      const desde = new Date(now.getTime() + (VENTANA_ASK_HORAS_MIN - 2) * 3600_000).toISOString();
      const hasta = new Date(now.getTime() + (VENTANA_ASK_HORAS_MAX + 2) * 3600_000).toISOString();
      const { data: sesiones, error: errSes } = await admin
        .from('sesiones').select('id, inicio')
        .eq('studio_id', studioId).eq('cancelada', false)
        .gte('inicio', desde).lte('inicio', hasta);
      if (errSes) throw new Error(errSes.message);
      const sesionPorId = new Map((sesiones ?? []).map(s => [s.id as string, s.inicio as string]));
      if (sesionPorId.size === 0) return [];

      const { data: reservas, error: errRes } = await admin
        .from('reservas').select('id, socio_id, sesion_id')
        .eq('studio_id', studioId).eq('estado', 'CONFIRMADA')
        .is('confirmacion_pedida_en', null)
        .in('sesion_id', Array.from(sesionPorId.keys()));
      if (errRes) throw new Error(errRes.message);

      return (reservas ?? [])
        .filter(r => r.socio_id && sesionPorId.has(r.sesion_id as string))
        .map(r => ({ ...r, sesionInicio: sesionPorId.get(r.sesion_id as string)! }))
        .filter(r => enVentanaDeAviso(horasHasta(r.sesionInicio, now))) as
        { id: string; socio_id: string; sesion_id: string; sesionInicio: string }[];
    });

    if (candidatas.length === 0) return { studioId, pedidas: 0, emailsEnviados: 0 };

    // El riesgo se calcula UNA vez por estudio con el snapshot completo (misma
    // fuente que R4/no-show.ts) — no tiene sentido recalcularlo reserva a
    // reserva. FUERA de step.run a propósito: Inngest serializa el resultado de
    // cada step a JSON para poder recuperarlo en un reintento, y eso destruye
    // los `Map` de `IndicesSenal`. No hay pérdida real: si el paso de más abajo
    // falla y reintenta, recalcular el snapshot es barato y no tiene efectos
    // secundarios (es solo lectura).
    const snapshot = await construirSnapshot(studioId, now);
    const idx = construirIndices(snapshot);

    let pedidas = 0, emailsEnviados = 0;
    for (const c of candidatas) {
      const riesgo = riesgoNoShowDeSocio(c.socio_id, idx, now);
      if (riesgo.nivel !== 'ALTO') continue;

      const r = await step.run(`pedir-${c.id}`, async () => {
        if (yaNoToca(c.sesionInicio)) return { pedida: false, emailEnviado: false };
        const admin = requireSupabaseAdmin();
        // Compare-and-set: marca pedida ANTES de enviar. Si otra ejecución llegó
        // antes (0 filas), no reenvía.
        const { data: marcada } = await admin
          .from('reservas').update({ confirmacion_pedida_en: new Date().toISOString() })
          .eq('id', c.id).is('confirmacion_pedida_en', null).select('id');
        if (!marcada || marcada.length === 0) return { pedida: false, emailEnviado: false };

        const datos = await datosParaEmail(admin, studioId, c.socio_id, c.sesion_id);
        if (!datos) return { pedida: true, emailEnviado: false };

        const token = firmarTokenConfirmacion(studioId, c.socio_id, c.id);
        const url = `${appUrl()}/confirmar-reserva/${token}`;
        const envio = await enviarEmailPedirConfirmacion({
          to: datos.socioEmail, toName: datos.socioNombre,
          marca: datos.marca, replyTo: datos.replyTo,
          claseNombre: datos.claseNombre, cuando: datos.cuando, url,
        });
        return { pedida: true, emailEnviado: 'ok' in envio && envio.ok === true };
      });
      if (r.pedida) pedidas++;
      if (r.emailEnviado) emailsEnviados++;
    }
    return { studioId, candidatas: candidatas.length, pedidas, emailsEnviados };
}

// ═══ RECORDATORIO + CORTE — mismo worker de cadencia rápida (cada 30 min) ═══

// ⚠️ SIN fan-out por estudio, y esto es lo que más cuesta de todo el módulo.
//
// Antes esto eran DOS funciones: un dispatcher `*/30` que abría un evento por
// estudio, y un worker que corría una vez por estudio y tic. Con 10 estudios
// activos son 48 × 10 = 480 ejecuciones al día, y cada una gastaba 2 pasos fijos
// (`para-recordar` y `pendientes`) aunque no hubiera absolutamente nada que
// hacer: ~31.000 pasos al mes, más del 60 % del plan free de Inngest, para un
// barrido que casi siempre no encuentra ni una reserva.
//
// Es EXACTAMENTE el mismo fallo que ya se corrigió en notif-automations.ts
// (recordatorios `*/15` con fan-out, que se comió el 84 % de la cuota en
// agosto de 2026) y en reservas-pendientes/lista-espera. Este se quedó atrás
// porque su frecuencia parecía inofensiva mirada sola: lo caro no es el `*/30`,
// es el `*/30` MULTIPLICADO por el número de estudios.
//
// Ahora es una sola ejecución por tic con dos consultas globales: 4 pasos por
// tic en vez de 2 + 2×(nº de estudios). A 10 estudios, de ~1.056 pasos/día a
// ~192. Y deja de crecer con los clientes, que era lo peor del patrón anterior.
//
// Lo que NO cambia: las ventanas, los predicados puros que deciden de verdad
// (`tocaRecordar`/`pasoElCorte`), el compare-and-set antes de enviar, y la
// separación en dos pasos de cancelar/avisar (ver la nota de I-2 más abajo).
// El `studioId` ya no viene del evento: viaja en cada fila.
// Auditoría #3 (2026-08-25): reducido de cada 30min a cada hora → ahorro 1.440/mes
// Auditoría INNGEST REDUCE (2026-09-09): cada 4 horas → ahorro 18/mes total (720→180 executions/mes)
// La precisión de ±4h sigue siendo válida; la ventana de corte es lo suficientemente rápida.
/** Una reserva que el corte tiene que recordar o liberar. El estudio viaja en la fila. */
type FilaCorte = { id: string; studio_id: string; socio_id: string; sesion_id: string; sesionInicio: string };

// Reservas a las que se les pidió confirmar, no han respondido, no se les ha
// recordado aún, y su clase está a mitad de camino (10-14h). Mismo patrón de
// pre-filtro SQL + decisión real en JS (`tocaRecordar`) que el resto del módulo.
async function leerParaRecordar(studioIds: string[], now: Date): Promise<FilaCorte[]> {
  const admin = requireSupabaseAdmin();
  const desde = new Date(now.getTime() + (VENTANA_RECORDATORIO_HORAS_MIN - 1) * 3600_000).toISOString();
  const hasta = new Date(now.getTime() + (VENTANA_RECORDATORIO_HORAS_MAX + 1) * 3600_000).toISOString();
  // Paginadas: al pasar de "un estudio" a "todos", estas lecturas quedan
  // expuestas al corte silencioso de 1.000 filas de PostgREST — la misma
  // trampa que trajo el arreglo anterior de este patrón.
  const { data: sesiones, error: errSes } = await fetchAllRows<{ id: string; inicio: string }>(
    '(global)', 'sesiones',
    (from, to) => admin.from('sesiones').select('id, inicio')
      .in('studio_id', studioIds).eq('cancelada', false)
      .gte('inicio', desde).lte('inicio', hasta).order('id').range(from, to),
  );
  if (errSes) throw new Error(errSes.message);
  const sesionPorId = new Map(sesiones.map(s => [s.id, s.inicio]));
  if (sesionPorId.size === 0) return [];

  const { data: reservas, error: errRes } = await fetchAllRows<{ id: string; studio_id: string; socio_id: string | null; sesion_id: string }>(
    '(global)', 'reservas',
    (from, to) => admin.from('reservas').select('id, studio_id, socio_id, sesion_id')
      .eq('estado', 'CONFIRMADA')
      .not('confirmacion_pedida_en', 'is', null)
      .is('confirmado_en', null)
      .is('recordatorio_confirmacion_en', null)
      .in('sesion_id', Array.from(sesionPorId.keys())).order('id').range(from, to),
  );
  if (errRes) throw new Error(errRes.message);

  return reservas
    .filter(r => r.socio_id && sesionPorId.has(r.sesion_id))
    .map(r => ({ ...r, sesionInicio: sesionPorId.get(r.sesion_id)! }))
    .filter(r => tocaRecordar(horasHasta(r.sesionInicio, now))) as FilaCorte[];
}

// Reservas a las que se les pidió confirmar, no han respondido, y su clase ya
// está dentro del corte. El filtro SQL es un pre-filtro amplio (mismo motivo que
// el barrido de aviso, arriba): `pasoElCorte` en JS, sobre el `inicio` exacto, es
// quien decide de verdad — nunca ha empezado la clase Y faltan ≤3h, ambas
// condiciones que solo la función pura conoce a la vez.
async function leerPendientesDelCorte(studioIds: string[], nowISO: string, now: Date): Promise<FilaCorte[]> {
  const admin = requireSupabaseAdmin();
  const hastaCorte = new Date(now.getTime() + (CUTOFF_HORAS_ANTES + 1) * 3600_000).toISOString();
  const { data: sesiones, error: errSes } = await fetchAllRows<{ id: string; inicio: string }>(
    '(global)', 'sesiones',
    (from, to) => admin.from('sesiones').select('id, inicio')
      .in('studio_id', studioIds).eq('cancelada', false)
      .gt('inicio', nowISO).lte('inicio', hastaCorte).order('id').range(from, to),
  );
  if (errSes) throw new Error(errSes.message);
  const sesionPorId = new Map(sesiones.map(s => [s.id, s.inicio]));
  if (sesionPorId.size === 0) return [];

  const { data: reservas, error: errRes } = await fetchAllRows<{ id: string; studio_id: string; socio_id: string | null; sesion_id: string }>(
    '(global)', 'reservas',
    (from, to) => admin.from('reservas').select('id, studio_id, socio_id, sesion_id')
      .eq('estado', 'CONFIRMADA')
      .not('confirmacion_pedida_en', 'is', null)
      .is('confirmado_en', null)
      .in('sesion_id', Array.from(sesionPorId.keys())).order('id').range(from, to),
  );
  if (errRes) throw new Error(errRes.message);

  return reservas
    .filter(r => r.socio_id && sesionPorId.has(r.sesion_id))
    .map(r => ({ ...r, sesionInicio: sesionPorId.get(r.sesion_id)! }))
    .filter(r => pasoElCorte(horasHasta(r.sesionInicio, now))) as FilaCorte[];
}

export const confirmacionRiesgoCorteDispatcher = inngest.createFunction(
  { id: 'confirmacion-riesgo-corte-dispatcher', triggers: [{ cron: '0 */4 * * *' }] },
  async ({ step }) => {
    const modo = modoColaConfirmacion();
    if (modo === 'on') {
      const r = await step.run('encolar-cortes', async () => {
        try {
          const nowISO = new Date().toISOString();
          const now = new Date(nowISO);
          const ids = await estudiosQuePidenConfirmacion();
          if (ids.length === 0) return { estudios: 0 };
          const filas = [...await leerParaRecordar(ids, now), ...await leerPendientesDelCorte(ids, nowISO, now)];
          // Una tarea por estudio: así la supresión de una ficha alcanza también a esta.
          const conTrabajo = [...new Set(filas.map(f => f.studio_id))].map(id => ({ id }));
          return { estudios: await encolar(COLA_CONFIRMACION_CORTE, conTrabajo, nowISO) };
        } catch (err) {
          Sentry.captureException(err, { tags: { area: 'cola' } });
          throw new Error('cola_no_disponible');
        }
      });
      await step.sendEvent('despertar-cola', ticks(1));
      return r;
    }
    if (hayProtegidos()) {
      await step.run('encolar-protegidos', async () => {
        try {
          const nowISO = new Date().toISOString();
          const dia = hoyEnEstudio(new Date(nowISO));
          const ids = (await estudiosQuePidenConfirmacion()).filter(id => estaProtegido(id, dia) && !estaRetenido(id));
          return await encolar(COLA_CONFIRMACION_CORTE, ids.map(id => ({ id })), nowISO);
        } catch (err) {
          // Que no deje sin reparto a los demás: lo recoge la pasada siguiente.
          Sentry.captureException(err, { tags: { area: 'cola' } });
          return 0;
        }
      });
    }
    if (modo === 'drenar' || hayProtegidos()) await step.sendEvent('despertar-cola', ticks(1));
    // El barrido conjunto de Inngest no toca a los protegidos.
    return recordarYCortar(step as unknown as Paso);
  },
);

async function estudiosQuePidenConfirmacion(soloEstudio?: string): Promise<string[]> {
  // `suspendido_en`: un estudio suspendido no debe seguir cortando reservas de riesgo.
  // Paginado: PostgREST corta a 1.000 filas en silencio.
  const { data, error } = await fetchAllRows<{ id: string }>(
    '(global)', 'studios',
    (from, to) => {
      const q = requireSupabaseAdmin().from('studios').select('id')
        .eq('pedir_confirmacion_riesgo', true).is('suspendido_en', null);
      return (soloEstudio ? q.eq('id', soloEstudio) : q).order('id').range(from, to);
    },
  );
  if (error) throw new Error(error.message);
  return data.map(s => s.id);
}

// Igual para los dos transportes. Con la cola va un estudio por tarea.
async function recordarYCortar(step: Paso, soloEstudio?: string, yaNoToca: YaNoToca = siempreToca) {
    // Todas las lecturas del tic van en UN step (antes cuatro: hora, estudios,
    // recordatorios y pendientes). Solo leen, así que repetirlas en un reintento no
    // tiene efectos. Las dos ventanas no se solapan (recordatorio a 10-14 h, corte
    // a ≤3 h), así que leer las pendientes antes de mandar los recordatorios no
    // cambia qué reservas se cortan.
    const { nowISO, studioIds, paraRecordar, pendientes } = await step.run('lecturas', async () => {
      const nowISO = new Date().toISOString();
      const now = new Date(nowISO);
      // Sin estudio es el barrido conjunto de Inngest: los protegidos van por la cola.
      const studioIds = (await estudiosQuePidenConfirmacion(soloEstudio))
        .filter(id => soloEstudio !== undefined || !estaProtegido(id, hoyEnEstudio(new Date(nowISO))));
      if (studioIds.length === 0) return { nowISO, studioIds, paraRecordar: [] as FilaCorte[], pendientes: [] as FilaCorte[] };
      return {
        nowISO, studioIds,
        paraRecordar: await leerParaRecordar(studioIds, now),
        pendientes: await leerPendientesDelCorte(studioIds, nowISO, now),
      };
    });
    if (studioIds.length === 0) return { estudios: 0, ejecutadoEn: nowISO };

    // Fuera del paso memorizado: alcanza también a una ejecución del barrido conjunto que estaba a medias.
    const sigue = (id: string) => soloEstudio !== undefined || !hayProtegidos() || !estaProtegido(id, hoyEnEstudio(new Date()));

    let recordadas = 0, emailsRecordatorio = 0;
    for (const c of paraRecordar) {
      const r = await step.run(`recordar-${c.id}`, async () => {
        if (yaNoToca(c.sesionInicio) || !sigue(c.studio_id)) return { recordada: false, emailEnviado: false };
        const admin = requireSupabaseAdmin();
        // Compare-and-set: marca recordada ANTES de enviar.
        const { data: marcada } = await admin
          .from('reservas').update({ recordatorio_confirmacion_en: new Date().toISOString() })
          .eq('id', c.id).is('recordatorio_confirmacion_en', null).select('id');
        if (!marcada || marcada.length === 0) return { recordada: false, emailEnviado: false };

        // El estudio sale de la FILA, no de un evento: sin fan-out ya no hay un
        // `studioId` de ámbito, y usar uno equivocado aquí firmaría el token de
        // confirmación contra otro tenant.
        const datos = await datosParaEmail(admin, c.studio_id, c.socio_id, c.sesion_id);
        if (!datos) return { recordada: true, emailEnviado: false };

        const token = firmarTokenConfirmacion(c.studio_id, c.socio_id, c.id);
        const url = `${appUrl()}/confirmar-reserva/${token}`;
        const envio = await enviarEmailRecordatorioConfirmacion({
          to: datos.socioEmail, toName: datos.socioNombre,
          marca: datos.marca, replyTo: datos.replyTo,
          claseNombre: datos.claseNombre, cuando: datos.cuando, url,
        });
        return { recordada: true, emailEnviado: 'ok' in envio && envio.ok === true };
      });
      if (r.recordada) recordadas++;
      if (r.emailEnviado) emailsRecordatorio++;
    }

    let liberadas = 0;
    for (const p of pendientes) {
      // I-2 (auditoría 2026-07-29): la cancelación y el email vivían en el
      // MISMO step.run. enviarEmailPlazaLiberada nunca lanza (siempre resuelve
      // {ok:false} en vez de rechazar), así que un fallo de envío no hacía
      // fallar el step -- Inngest lo daba por bueno y memoizaba el resultado
      // para siempre. La socia se quedaba sin plaza y sin ningún aviso, sin
      // reintento posible. Separado en dos steps: la cancelación (idempotente,
      // vía compare-and-set en ejecutarCancelacionReserva) queda memoizada tal
      // cual, y el envío lanza de verdad ante un fallo real -- así Inngest
      // reintenta SOLO ese step, sin repetir la cancelación.
      const r = await step.run(`liberar-${p.id}`, async () => {
        if (yaNoToca(p.sesionInicio) || !sigue(p.studio_id)) return { liberada: false };
        const admin = requireSupabaseAdmin();
        // El estado se vuelve a mirar aquí: entre el listado y este paso pudo confirmar, o recepción pudo
        // marcarla «Vino» (se pasa lista desde una hora antes, y este corte llega hasta el inicio).
        // `cancelar_reserva_plaza` no basta: para ella una ASISTIDA sigue ocupando plaza y la cancelaría.
        const { data: viva, error: errViva } = await admin.from('reservas').select('estado, confirmado_en')
          .eq('id', p.id).eq('studio_id', p.studio_id).maybeSingle();
        if (errViva) throw new Error(errViva.message);
        if (viva?.estado !== 'CONFIRMADA' || viva.confirmado_en) return { liberada: false };
        // Igual que arriba: el estudio viene de la FILA. Aquí importa todavía
        // más, porque `ejecutarCancelacionReserva` acota por tenant — un
        // studioId de ámbito equivocado cancelaría contra el estudio que no es.
        // Fase 3: este corte es automático — nadie pulsó "cancelar", así que
        // no debe generar penalización aunque caiga dentro de la ventana.
        const res = await ejecutarCancelacionReserva(admin, { studioId: p.studio_id, reservaId: p.id, socioId: null, omitirPenalizacion: true });
        // Solo `liberada` sale hacia Inngest (EE. UU.): el nombre y el email de la socia se
        // leen en el step del aviso, que es el único que los necesita y no los devuelve.
        // (Una ejecución en curso con el resultado antiguo, que traía `datos`, se
        // reproduce igual: aquí solo se lee `liberada`.)
        if ('error' in res) return { liberada: false };
        return { liberada: true };
      });
      if (r.liberada) liberadas++;
      if (r.liberada) {
        await step.run(`avisar-liberada-${p.id}`, async () => {
          const datos = await datosParaEmail(requireSupabaseAdmin(), p.studio_id, p.socio_id, p.sesion_id);
          if (!datos) return;
          const res = await enviarEmailPlazaLiberada({
            to: datos.socioEmail, toName: datos.socioNombre,
            marca: datos.marca, replyTo: datos.replyTo,
            claseNombre: datos.claseNombre, cuando: datos.cuando,
            idempotencyKey: `confirmacion-liberada/${p.id}`,
          });
          // `skipped` (Resend sin configurar) no es un fallo transitorio -- no
          // tiene sentido reintentarlo. Un `error` real sí: se lanza para que
          // Inngest reintente este step (no la cancelación, ya memoizada).
          if (!res.ok && !('skipped' in res)) throw new Error(`enviarEmailPlazaLiberada: ${limpiarTexto(String(res.error))}`);
        });
      }
    }
    return {
      estudios: studioIds.length,
      paraRecordar: paraRecordar.length, recordadas, emailsRecordatorio,
      revisadas: pendientes.length, liberadas,
    };
}

// ═══ Transporte por la cola interna (apagado) ═══════════════════════════════

async function encolar(tipo: string, estudios: { id: string }[], nowISO: string): Promise<number> {
  const almacen = almacenSupabase(requireSupabaseAdmin());
  for (const s of estudios) await almacen.encolar(tipo, s.id, { studioId: s.id, nowISO });
  return estudios.length;
}

// Por la cola un paso puede retomarse mucho después de leer: con la clase empezada ya no se toca.
// El aviso de una plaza YA liberada no pasa por aquí, para no perderlo.
type YaNoToca = (sesionInicio: string) => boolean;
const siempreToca: YaNoToca = () => false;
const claseEmpezada: YaNoToca = inicio => Date.parse(inicio) <= Date.now();

// La tarea solo dice el estudio: el flujo lee lo que toca AHORA, así una que quedó parada no
// descarta el ciclo ni trabaja con la hora de cuando se encoló.
export const manejadoresConfirmacion: Record<string, Manejador> = {
  [COLA_CONFIRMACION_ASK]: {
    concurrencia: CONCURRENCIA_ASK, intentos: 4,
    ejecutar: (carga, paso) => pedirConfirmacionesDeEstudio(paso, (carga as { studioId: string }).studioId, new Date().toISOString(), claseEmpezada),
  },
  // Cinco intentos: los que da Inngest por defecto al corte.
  [COLA_CONFIRMACION_CORTE]: {
    concurrencia: 1, intentos: 5,
    ejecutar: (carga, paso) => recordarYCortar(paso, (carga as { studioId: string }).studioId, claseEmpezada),
  },
};
