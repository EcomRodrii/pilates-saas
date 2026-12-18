// Lee lo que Tentare ya tiene para comparar con un export de grupos de Momence (`simularMigracionGrupos`). SOLO LEE.

import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '../utils.ts';
import { horaInicioLocalDe, HORIZONTE_MATERIALIZAR_DIAS } from '../plazas-fijas-slot.ts';
import type { EstadoTentare } from '../migracion/plazas-fijas-simulacion.ts';

const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

export async function leerEstadoTentareParaMigracion(admin: SupabaseClient, studioId: string): Promise<EstadoTentare> {
  const hoy = hoyEnEstudio();
  const hasta = new Date(Date.now() + HORIZONTE_MATERIALIZAR_DIAS * 86_400_000).toISOString();
  const [socios, salas, planes, suscripciones, sesiones, plazas, tipos] = await Promise.all([
    admin.from('socios').select('id, email').eq('studio_id', studioId).not('email', 'is', null).limit(20000),
    admin.from('salas').select('id, nombre').eq('studio_id', studioId),
    admin.from('planes_tarifa').select('id, nombre, tipo, limite_mensual, plaza_fija_respeta_limite_mensual, reparto_sesiones').eq('studio_id', studioId),
    admin.from('suscripciones').select('socio_id, plan_id, sesiones_restantes, fecha_fin').eq('studio_id', studioId).eq('estado', 'ACTIVA'),
    admin.from('sesiones').select('id, sala_id, tipo_clase_id, inicio, cancelada, aforo_maximo').eq('studio_id', studioId)
      .gt('inicio', new Date().toISOString()).lt('inicio', hasta).order('inicio', { ascending: true }).limit(5000),
    admin.from('plazas_fijas').select('socio_id, sala_id, dia_semana, hora_inicio, estado').eq('studio_id', studioId).in('estado', ['ACTIVA', 'PAUSADA']),
    admin.from('tipos_clase').select('*').eq('studio_id', studioId),
  ]);
  const fallo = [socios, salas, planes, suscripciones, sesiones, plazas, tipos].find((r) => r.error)?.error;
  if (fallo) throw new Error(`leer estado para la simulación: ${fallo.message}`);
  const ids = (sesiones.data ?? []).map((s) => s.id as string);
  const reservas = ids.length
    ? await admin.from('reservas').select('socio_id, sesion_id, estado').eq('studio_id', studioId).in('sesion_id', ids.slice(0, 5000)).in('estado', ['CONFIRMADA', 'ASISTIDA'])
    : { data: [] as Array<Record<string, unknown>>, error: null };
  // Un fallo aquí no es «no hay reservas»: el aforo de esas clases queda sin verificar.
  const ocupacionNoVerificable = !!reservas.error;
  const ocupadas = new Map<string, number>();
  for (const r of reservas.data ?? []) ocupadas.set(r.sesion_id as string, (ocupadas.get(r.sesion_id as string) ?? 0) + 1);
  const cierres = new Map<string, boolean>();
  const fechas = [...new Set((sesiones.data ?? []).map((s) => hoyEnEstudio(new Date(s.inicio as string))))];
  // Ni un fallo es «día abierto»: la fecha queda sin verificar.
  const sinCierre = new Set<string>();
  await Promise.all(fechas.map(async (f) => {
    const { data, error } = await admin.rpc('fecha_en_cierre', { p_studio_id: studioId, p_fecha: f });
    if (error) sinCierre.add(f); else cierres.set(f, data === true);
  }));

  const planPorId = new Map((planes.data ?? []).map((p) => [p.id as string, p]));
  const tarifas: EstadoTentare['tarifas'] = {};
  for (const p of planes.data ?? []) {
    tarifas[norm(p.nombre as string)] = {
      id: p.id as string, tipo: p.tipo === 'MENSUAL' ? 'MENSUAL' : p.tipo === 'BONO' ? 'BONO' : 'OTRO',
      limiteMensual: (p.limite_mensual as number | null) ?? null, respetaLimiteMensual: !!p.plaza_fija_respeta_limite_mensual,
      repartoPorActividad: p.reparto_sesiones != null,
    };
  }
  const cuotas: EstadoTentare['cuotas'] = {};
  for (const s of suscripciones.data ?? []) {
    if (!planPorId.has(s.plan_id as string) || (s.fecha_fin && (s.fecha_fin as string) < hoy)) continue;
    cuotas[s.socio_id as string] = { tarifaId: s.plan_id as string, sesionesRestantes: (s.sesiones_restantes as number | null) ?? null, fechaFin: s.fecha_fin ? (s.fecha_fin as string).slice(0, 10) : null };
  }
  return {
    clientesPorEmail: Object.fromEntries((socios.data ?? []).map((s) => [norm(s.email as string), s.id as string])),
    salas: Object.fromEntries((salas.data ?? []).map((s) => [norm(s.nombre as string), s.id as string])),
    tarifas, cuotas,
    sesiones: (sesiones.data ?? []).map((s) => {
      const fecha = hoyEnEstudio(new Date(s.inicio as string));
      return {
        id: s.id as string, salaId: s.sala_id as string, fecha, hora: horaInicioLocalDe(s.inicio as string),
        cancelada: !!s.cancelada, diaCerrado: cierres.get(fecha) === true,
        plazasLibres: Math.max(0, ((s.aforo_maximo as number | null) ?? 0) - (ocupadas.get(s.id as string) ?? 0)),
        tipoClaseId: (s.tipo_clase_id as string | null) ?? null,
        ocupacionNoVerificable, cierreNoVerificable: sinCierre.has(fecha),
      };
    }),
    plazasExistentes: (plazas.data ?? []).map((p) => ({ socioId: p.socio_id as string, salaId: p.sala_id as string, diaSemana: p.dia_semana as number, hora: p.hora_inicio as string })),
    reservasExistentes: (reservas.data ?? []).map((r) => ({ socioId: r.socio_id as string, sesionId: r.sesion_id as string })),
    topePorTipo: Object.fromEntries((tipos.data ?? []).map((t) => [t.id as string, (t.max_plazas_fijas as number | null) ?? null])),
  };
}
