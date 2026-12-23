// Lectura de los hechos de cada fecha de una clase fija para `planificarClaseFija` (lib/plazas-fijas-previsualizacion.ts).
// SOLO LEE: ni reserva, ni escribe, ni cobra. Lo usan la app (antes de pedir la clase fija) y recepción (antes de darla y para ver
// por qué falta una fecha). Las comprobaciones de «se puede dar» son las MISMAS que al confirmar (`validarPlazaFijaDesdeSesion`),
// y los hechos de cada fecha salen de las mismas funciones de base de datos que usa el motor, no de una copia.

import type { SupabaseClient } from '@supabase/supabase-js';
import { franjaLocalDe, hoyEnEstudio } from '@/lib/utils';
import {
  planificarClaseFija, sesionesDeLaFranja, type CuotaDelPlan, type FechaCandidata, type PlanClaseFija,
} from '@/lib/plazas-fijas-previsualizacion';
import { cupoAutomatico } from '@/lib/plazas-fijas-reglas';
import { fechaEnPausa } from '@/lib/plazas-fijas-pausa';
import { HORIZONTE_MATERIALIZAR_DIAS, horaInicioLocalDe, normalizarHoraInicio } from '@/lib/plazas-fijas-slot';
import {
  aprobacionPlazaFija, motivoNoAprobacionAutomatica, TEXTOS_PLAZA_FIJA_ALUMNA, TEXTOS_PLAZA_FIJA_PANEL, validarPlazaFijaDesdeSesion,
} from '@/lib/db/supabase-data-admin';

/** Cuántas fechas se enseñan: lo bastante para ver el mes entero y el siguiente. */
const MAX_FECHAS = 8;

export type ResultadoPrevisualizacion =
  | {
      ok: true;
      plan: PlanClaseFija;
      /** Cuántos clientes tienen ya clase fija en la franja y el tope explícito del estudio (si lo hay). */
      grupo: { ocupadas: number; tope: number | null };
      /** Lo que pasa con las fechas sin reservar: ver `EntradaPlan.aprobacion`. */
      aprobacion: 'INMEDIATA' | 'ESTUDIO';
    }
  | { ok: false; error: string; status: number };

const mesDe = (ymd: string) => ymd.slice(0, 7);

/** Los datos de una lectura, o la excepción: un fallo no se lee como «no hay nada». */
function leido<R extends { data: unknown; error: { message: string } | null }>(r: R): R['data'] {
  if (r.error) throw new Error(`vista previa de clase fija: ${r.error.message}`);
  return r.data;
}

export async function previsualizarClaseFija(
  admin: SupabaseClient,
  /** `plazaId`: ya es del grupo (recepción mira por qué falta alguna fecha): se ve su estado actual, no se pide nada. */
  p: { studioId: string; socioId: string; sesionId: string; quien: 'ALUMNA' | 'RECEPCION'; plazaId?: string },
): Promise<ResultadoPrevisualizacion> {
  const textos = p.quien === 'ALUMNA' ? TEXTOS_PLAZA_FIJA_ALUMNA : TEXTOS_PLAZA_FIJA_PANEL;
  const hoy = hoyEnEstudio();
  // Una plaza que ya existe: la franja sale de ella (y la clase de referencia es la próxima de esa franja), no de una clase elegida.
  let sesionBase = p.sesionId;
  let plazaActual: { estado: string; pausaDesde: string | null; pausaHasta: string | null } | null = null;
  if (p.plazaId) {
    const fila = leido(await admin.from('plazas_fijas')
      .select('sala_id, dia_semana, hora_inicio, tipo_clase_id, estado, pausa_desde, pausa_hasta')
      .eq('id', p.plazaId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).maybeSingle());
    if (!fila) return { ok: false, error: 'Clase fija no encontrada', status: 404 };
    plazaActual = { estado: fila.estado as string, pausaDesde: (fila.pausa_desde as string | null) ?? null, pausaHasta: (fila.pausa_hasta as string | null) ?? null };
    const proximas = leido(await admin.from('sesiones').select('id, tipo_clase_id, inicio')
      .eq('studio_id', p.studioId).eq('sala_id', fila.sala_id as string).gt('inicio', new Date().toISOString()).order('inicio', { ascending: true }).limit(200));
    const base = (proximas ?? []).find((s) => franjaLocalDe(s.inicio as string).dow === fila.dia_semana
      && horaInicioLocalDe(s.inicio as string) === normalizarHoraInicio(fila.hora_inicio as string)
      && (!fila.tipo_clase_id || s.tipo_clase_id === fila.tipo_clase_id));
    if (!base) return { ok: false, error: 'No hay ninguna clase programada en su horario en las próximas semanas.', status: 404 };
    sesionBase = base.id as string;
  }
  // Las mismas reglas que dar la plaza: lo que no se le podría dar, no se enseña como si se fuera a dar.
  const v = await validarPlazaFijaDesdeSesion(admin, {
    studioId: p.studioId, socioId: p.socioId, plazaId: p.plazaId,
    datos: { sesionId: sesionBase, spotId: null, vigenciaDesde: hoy, vigenciaHasta: null },
  }, textos, { ignorarVencidas: true });
  if (!v.ok) return { ok: false, error: v.error, status: v.error === 'Clase no encontrada' ? 404 : 400 };

  // El tope explícito del estudio y quién ocupa ya la franja. Con la franja llena no hay nada que enseñar: no se puede dar.
  const dia = v.dow as number;
  const hora = v.horaInicio as string;
  // Sin la función ni la columna de la migración del tope: se publica antes o después que ella. `*` trae la columna si existe y
  // las plazas se cuentan sobre la tabla de siempre. Un error de lectura no se toma por «vacío»: corta la vista previa.
  const [tipo, plazas] = await Promise.all([
    v.tipoClaseId
      ? admin.from('tipos_clase').select('*').eq('id', v.tipoClaseId).eq('studio_id', p.studioId).maybeSingle().then(leido)
      : Promise.resolve(null),
    admin.from('plazas_fijas').select('socio_id, tipo_clase_id, vigencia_hasta')
      .eq('studio_id', p.studioId).eq('sala_id', v.salaId).eq('dia_semana', dia).eq('hora_inicio', hora)
      .in('estado', ['ACTIVA', 'PAUSADA']).then(leido),
  ]);
  const tope = (tipo?.max_plazas_fijas as number | null | undefined) ?? null;
  // Personas distintas, sin contar a quien pide: lo mismo que `plaza_fija_ocupadas`.
  const ocupadas = new Set((plazas ?? [])
    .filter((f) => f.socio_id !== p.socioId && (!f.vigencia_hasta || (f.vigencia_hasta as string) >= hoy)
      && (!f.tipo_clase_id || !v.tipoClaseId || f.tipo_clase_id === v.tipoClaseId))
    .map((f) => f.socio_id as string)).size;
  if (!p.plazaId && tope != null && ocupadas >= tope) {
    return { ok: false, error: 'Esta clase ya tiene todas las plazas fijas que el estudio permite. Puedes reservarla clase a clase.', status: 409 };
  }

  // Las próximas fechas de la franja (sala + día + hora local + tipo).
  const futuras = leido(await admin.from('sesiones')
    .select('id, sala_id, tipo_clase_id, inicio, fin, cancelada, aforo_maximo')
    .eq('studio_id', p.studioId).eq('sala_id', v.salaId)
    .gt('inicio', new Date().toISOString())
    .lt('inicio', new Date(Date.now() + HORIZONTE_MATERIALIZAR_DIAS * 86_400_000).toISOString())
    .order('inicio', { ascending: true }).limit(400));
  const conFecha = (futuras ?? []).map((s) => ({
    ...s, salaId: s.sala_id as string, tipoClaseId: (s.tipo_clase_id as string | null) ?? null,
    fecha: hoyEnEstudio(new Date(s.inicio as string)), hora: horaInicioLocalDe(s.inicio as string),
  }));
  const candidatas = sesionesDeLaFranja(conFecha, { salaId: v.salaId as string, diaSemana: dia, hora, tipoClaseId: v.tipoClaseId }).slice(0, MAX_FECHAS);

  const ids = candidatas.map((s) => s.id as string);
  const fechasYmd = candidatas.map((s) => hoyEnEstudio(new Date(s.inicio as string)));
  const meses = [...new Set(fechasYmd.map(mesDe))];

  const [reservasDelPlan, vivas, estudio, delMes] = (await Promise.all([
    ids.length
      ? admin.from('reservas').select('sesion_id, estado, cancelada_motivo')
          .eq('studio_id', p.studioId).eq('socio_id', p.socioId).in('sesion_id', ids)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ids.length
      ? admin.from('reservas').select('sesion_id').eq('studio_id', p.studioId).in('sesion_id', ids).in('estado', ['CONFIRMADA', 'ASISTIDA'])
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    admin.from('studios').select('cancelacion_ventana_horas').eq('id', p.studioId).maybeSingle(),
    // Lo que ya cuenta contra el máximo del mes: lo mismo que cuenta `calcular_excede_limite_mensual`.
    v.cuota.limiteMensual != null && v.cuota.plazaFijaRespetaLimiteMensual
      ? admin.from('reservas').select('estado, gasta_clase_cuota, sesiones!inner(inicio, cancelada, tipo_clase_id)')
          .eq('studio_id', p.studioId).eq('socio_id', p.socioId)
          .in('estado', ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO', 'CANCELADA'])
          .gte('sesiones.inicio', new Date(`${meses[0]}-01T00:00:00Z`).toISOString())
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]).then((rs) => rs.map((r) => leido(r as { data: unknown; error: { message: string } | null })))) as [
    Array<Record<string, unknown>> | null, Array<Record<string, unknown>> | null,
    { cancelacion_ventana_horas: number | null } | null, Array<Record<string, unknown>> | null,
  ];

  const ocupadasPorSesion = new Map<string, number>();
  for (const r of vivas ?? []) ocupadasPorSesion.set(r.sesion_id as string, (ocupadasPorSesion.get(r.sesion_id as string) ?? 0) + 1);
  const ventanaHoras = (tipo?.ventana_cancelacion_horas as number | null | undefined) ?? (estudio?.cancelacion_ventana_horas as number | null | undefined) ?? 0;

  // Cuota repartida: lo que queda de la actividad en el periodo de cada fecha, contado por la base.
  const reparte = !!v.cuota.repartoSesiones?.length;
  const saldos = new Map<number, { periodo: string; libres: number }>();
  if (reparte && candidatas.length) {
    const filas = leido(await admin.rpc('plaza_fija_saldo_fechas', {
      p_studio_id: p.studioId, p_socio_id: p.socioId, p_tipo_clase_id: v.tipoClaseId,
      p_inicios: candidatas.map((s) => s.inicio as string),
    })) as Array<{ inicio: string; periodo: string; libres: number }> | null;
    for (const f of filas ?? []) saldos.set(Date.parse(f.inicio), { periodo: f.periodo, libres: f.libres });
  }

  // Hechos por fecha con las funciones de la base que ya usa el motor.
  const hechos = await Promise.all(candidatas.map(async (s, i): Promise<FechaCandidata> => {
    const sesionId = s.id as string;
    const reserva = (reservasDelPlan ?? []).filter((r) => r.sesion_id === sesionId);
    const viva = reserva.find((r) => ['CONFIRMADA', 'ASISTIDA'].includes(r.estado as string));
    const pendiente = reserva.find((r) => r.estado === 'PENDIENTE_APROBACION');
    const espera = reserva.find((r) => r.estado === 'LISTA_ESPERA');
    const [cerrado, pausa, aforo, conflicto] = (await Promise.all([
      admin.rpc('fecha_en_cierre', { p_studio_id: p.studioId, p_fecha: fechasYmd[i] }),
      admin.rpc('socio_en_pausa', { p_studio_id: p.studioId, p_socio_id: p.socioId, p_fecha: fechasYmd[i] }),
      admin.rpc('aforo_efectivo', { p_sesion_id: sesionId }),
      admin.rpc('socio_tiene_conflicto_horario', {
        p_studio_id: p.studioId, p_socio_id: p.socioId, p_sesion_id: sesionId, p_inicio: s.inicio, p_fin: s.fin,
      }),
    ]).then((rs) => rs.map(leido))) as [unknown, unknown, unknown, unknown];
    const libres = Math.max(0, (typeof aforo === 'number' ? aforo : (s.aforo_maximo as number | null) ?? 0) - (ocupadasPorSesion.get(sesionId) ?? 0));
    return {
      sesionId, fecha: fechasYmd[i], cancelada: !!s.cancelada, diaCerrado: cerrado === true,
      dentroDePlazo: Date.parse(s.inicio as string) < Date.now() + ventanaHoras * 3_600_000,
      enPausa: pausa === true || (!!plazaActual && (plazaActual.estado === 'PAUSADA' || fechaEnPausa({ pausaDesde: plazaActual.pausaDesde, pausaHasta: plazaActual.pausaHasta }, fechasYmd[i]))),
      reserva: viva ? 'CONFIRMADA' : pendiente ? 'PENDIENTE_APROBACION' : espera ? 'LISTA_ESPERA' : null,
      // Una cancelación a mano (no la del sistema al soltar la plaza) es una decisión suya: el motor no la deshace.
      canceladaPorElla: reserva.some((r) => r.estado === 'CANCELADA' && r.cancelada_motivo !== 'plaza_fija_retirada'),
      conflictoHorario: conflicto === true && !viva,
      plazasLibres: libres,
      saldo: saldos.get(Date.parse(s.inicio as string)) ?? null,
    };
  }));

  const usadasPorMes: Record<string, number> = {};
  for (const r of delMes ?? []) {
    const ses = (Array.isArray(r.sesiones) ? r.sesiones[0] : r.sesiones) as { inicio: string; cancelada: boolean | null } | undefined;
    if (!ses || ses.cancelada) continue;
    // Una cancelada solo cuenta si gastó la clase de la cuota (cancelación tardía).
    if (r.estado === 'CANCELADA' && !r.gasta_clase_cuota) continue;
    const m = mesDe(hoyEnEstudio(new Date(ses.inicio)));
    usadasPorMes[m] = (usadasPorMes[m] ?? 0) + 1;
  }

  const cuota: CuotaDelPlan = {
    nombre: v.cuota.nombre, limiteMensual: v.cuota.limiteMensual ?? null, respetaLimiteMensual: !!v.cuota.plazaFijaRespetaLimiteMensual,
    reparto: reparte,
  };

  // ¿Se da al momento o la decide el estudio? Las mismas reglas que la aprobación automática (la petición real las vuelve a pasar).
  let aprobacion: 'INMEDIATA' | 'ESTUDIO' = 'INMEDIATA';
  if (p.quien === 'ALUMNA' && !p.plazaId) {
    const modo = await aprobacionPlazaFija(admin, p.studioId);
    const aforoClase = candidatas[0] ? (candidatas[0].aforo_maximo as number | null) : null;
    const topeAuto = cupoAutomatico(aforoClase, modo.topePct);
    aprobacion = 'ESTUDIO';
    if (modo.modo === 'AUTOMATICA' && ocupadas < topeAuto) {
      const motivo = await motivoNoAprobacionAutomatica(admin, { studioId: p.studioId, socioId: p.socioId, tipoClaseId: v.tipoClaseId, superaLimite: !!v.exceso });
      if (!motivo) aprobacion = 'INMEDIATA';
    }
  }

  const plan = planificarClaseFija({ fechas: hechos, cuota, usadasPorMes, aprobacion });
  return { ok: true, plan, grupo: { ocupadas, tope }, aprobacion };
}
