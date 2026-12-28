import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { instanteEnEstudio } from '@/lib/utils';
import { fechaEnZona } from '@/lib/student/agenda-instructora';
import { MAX_DIAS_ANTELACION_NUEVA_CLASE, type OpcionesNuevaClase } from '@/lib/student/nueva-clase';
import { crearClasePuntual, type ResultadoCrearClase } from '@/lib/portal-instructora/crear-clase-servidor';
import { aforoValido, faltaConfirmarAforo, mensajeSolapeEquipo, type AvisoAforo } from '@/lib/gestion/clase-reglas';
import { conReintentoPorInterbloqueo, ocupaPlaza } from '@/lib/reservas/consumo-bono-reserva';
import { esReservaPlazaFija } from '@/lib/reservas/plaza-fija-id';
import { llamarCorregirAsistenciasDeSesion } from '@/lib/reservas/liberacion';
import { cancelarReservasDeSesion, cancelarSesionPorMinimoNoAlcanzado, type FilaCorregida } from '@/lib/db/supabase-data-admin';
import { MENSAJE_CLASE_DADA } from '@/lib/calendario-estado';
import { COLUMNAS_COBRO_EN_MARCHA } from '@/lib/billing/remesa-sepa-reglas';
import { liberarCheckoutLock, reclamarCheckoutLock } from '@/lib/billing/checkout-lock';
import { nombreEnLista, queImparten } from '@/lib/equipo';
import { listarAusencias } from '@/lib/sustituciones/ausencias-servidor';

// Tentare Manager (Fase 3a-1): el equipo (propietaria, manager, recepción) crea una clase PUNTUAL y mueve la hora o la
// sala de una clase puntual, desde el móvil. Lo estructural (series, plazas fijas, precios) sigue en el panel.
// Fase 3a-2: también cancela UNA clase (la serie entera sigue en el panel), con el mismo camino de servidor que el cron de
// mínimo de asistentes y los cierres del centro.
//
// ⚠️ Service-role: la RLS no actúa. La ruta ya ha comprobado el rol (`puedeGestionarCalendario`, sin INSTRUCTOR) y la
// sede sale de la sesión, nunca del body. Aquí se repite a mano lo que el panel tiene en su RLS y en su formulario:
//   - tipo, sala e instructora del MISMO estudio (una ajena responde igual que una que no existe);
//   - nada en el pasado ni a más de N días, nada que cruce la medianoche;
//   - una clase cancelada, ya empezada o de una serie NO se mueve desde aquí;
//   - al cambiar de sala, no se tocan las plazas asignadas en el mapa ni se deja a nadie sin sitio.
// Los choques de horario de sala e instructora los decide la base de datos (exclusiones 0048 y 0074): se traducen.

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

function adminOLanza(): Admin {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');
  return admin;
}

export interface OpcionesClaseGestion extends OpcionesNuevaClase {
  instructoras: { id: string; nombre: string }[];
}

/** Quién está de vacaciones o de baja el día de esa clase. Como en el panel: no se ofrece para darla. */
async function ausentesEn(admin: Admin, studioId: string, sesionId: string): Promise<(id: string) => boolean> {
  const [clase, ausencias] = await Promise.all([
    admin.from('sesiones').select('inicio').eq('id', sesionId).eq('studio_id', studioId).maybeSingle(),
    listarAusencias(admin, { studioId, alcance: 'estudio' }),
  ]);
  if (clase.error) throw clase.error;
  if (!clase.data) return () => false;
  const dia = fechaEnZona(clase.data.inicio as string);
  return (id) => ausencias.some((a) => a.instructorId === id && a.desde <= dia && dia <= a.hasta);
}

/** Lo que puede elegir al crear: tipos activos, salas e instructoras que dan clase. Con `sesionId`, quién puede dar ESA clase. */
export async function opcionesClaseGestion(p: { studioId: string; sesionId?: string | null }): Promise<OpcionesClaseGestion> {
  const admin = adminOLanza();
  const ausente = p.sesionId ? await ausentesEn(admin, p.studioId, p.sesionId) : () => false;
  const [tipos, salas, instructoras] = await Promise.all([
    // Con un tipo archivado no se programan clases nuevas (lo rechaza un trigger en `sesiones`).
    admin.from('tipos_clase').select('id, nombre, color, duracion_minutos, aforo_por_defecto')
      .eq('studio_id', p.studioId).is('archivado_en', null)
      .order('orden', { ascending: true, nullsFirst: false }).order('nombre', { ascending: true }),
    admin.from('salas').select('id, nombre, capacidad').eq('studio_id', p.studioId).order('nombre', { ascending: true }),
    admin.from('instructores').select('id, nombre, email, telefono, activo, rol, da_clases').eq('studio_id', p.studioId).order('nombre', { ascending: true }),
  ]);
  if (tipos.error) throw tipos.error;
  if (salas.error) throw salas.error;
  if (instructoras.error) throw instructoras.error;
  return {
    puedeCrear: true,
    tipos: ((tipos.data ?? []) as Array<{ id: string; nombre: string | null; color: string | null; duracion_minutos: number | null; aforo_por_defecto: number | null }>)
      .map((t) => ({ id: t.id, nombre: t.nombre || 'Clase', color: t.color ?? null, duracionMin: Number(t.duracion_minutos) || 60, aforo: t.aforo_por_defecto ?? null })),
    salas: ((salas.data ?? []) as Array<{ id: string; nombre: string | null; capacidad: number | null }>)
      .map((s) => ({ id: s.id, nombre: s.nombre || 'Sala', capacidad: s.capacidad ?? null })),
    // La misma regla que el panel: ni recepción ni quien está marcado como que no da clases.
    instructoras: queImparten(((instructoras.data ?? []) as Array<{ id: string; nombre: string | null; email: string | null; telefono: string | null; activo: boolean | null; rol: string | null; da_clases: boolean | null }>)
      .map((i) => ({ ...i, nombre: i.nombre || 'Instructora', daClases: i.da_clases })))
      .filter((i) => !ausente(i.id))
      .map((i, _n, todas) => ({ id: i.id, nombre: nombreEnLista(i, todas) })),
  };
}

export async function crearClaseGestion(
  p: { studioId: string; instructorId: string; tipoClaseId: string; salaId: string; fecha: string; hora: string },
  ahoraMs: number = Date.now(),
): Promise<ResultadoCrearClase> {
  const admin = adminOLanza();
  const { data: instructora, error } = await admin.from('instructores').select('id, activo')
    .eq('id', p.instructorId).eq('studio_id', p.studioId).maybeSingle();
  if (error) throw error;
  if (!instructora) return { ok: false, status: 404, error: 'Esa instructora ya no está en el estudio.' };
  if ((instructora as { activo: boolean | null }).activo === false) {
    return { ok: false, status: 409, error: 'Esa instructora está de baja: elige a otra.' };
  }
  return crearClasePuntual(admin, p, ahoraMs, { avisaPropietaria: false, mensajeSolape: mensajeSolapeEquipo });
}

export type ResultadoMoverClase =
  | { ok: true; sesionId: string; inicio: string; cambioHora: boolean; cambioSala: boolean; aforoAjustado: boolean; sinCambios: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string };

/** Los códigos fijos de `public.mover_clase_gestion` (migr 20261222130000) → qué se le dice a la persona. */
function traducirErrorMover(mensaje: string, codigo: string | undefined): Extract<ResultadoMoverClase, { ok: false }> | null {
  if (codigo === '23P01') return { ok: false, status: 409, error: mensajeSolapeEquipo(mensaje) };
  if (mensaje.includes('SESION_NO_ENCONTRADA')) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  if (mensaje.includes('SESION_CANCELADA')) return { ok: false, status: 409, error: 'Esa clase está cancelada.' };
  if (mensaje.includes('SESION_DE_SERIE')) {
    return { ok: false, status: 409, error: 'Esta clase es de una serie: cámbiala en «Más de esta clase» para no desordenar las demás.' };
  }
  if (mensaje.includes('SESION_EMPEZADA')) return { ok: false, status: 409, error: 'Esta clase ya ha empezado: no se mueve.' };
  if (mensaje.includes('HORA_PASADA')) {
    return { ok: false, status: 400, error: 'Esa hora ya ha pasado: una clase solo se mueve a una hora por venir.' };
  }
  if (mensaje.includes('HORA_INVALIDA')) return { ok: false, status: 400, error: 'Elige un día y una hora que existan.' };
  if (mensaje.includes('SALA_NO_ENCONTRADA')) return { ok: false, status: 404, error: 'Esa sala ya no está en el estudio.' };
  if (mensaje.includes('MAPA_ASIGNADO')) {
    return { ok: false, status: 409, error: 'Hay plazas asignadas en el mapa de la sala: cambia la sala en «Más de esta clase» para reasignarlas.' };
  }
  const averia = /AFORO_EFECTIVO:(\d+):(\d+)/.exec(mensaje);
  if (averia) {
    return { ok: false, status: 409, error: `Por una máquina averiada esa sala u hora solo tiene ${averia[1]} plazas útiles y la clase ya tiene ${averia[2]} reservas.` };
  }
  const menor = /SALA_MENOR:(\d+):(\d+)/.exec(mensaje);
  if (menor) return { ok: false, status: 409, error: `Esa sala tiene ${menor[1]} plazas y la clase ya tiene ${menor[2]} reservas.` };
  return null;
}

/**
 * Mueve la hora y/o la sala de una clase puntual. `fecha`+`hora` van juntas; sin ninguna de las dos no cambia la hora.
 * Aquí solo se valida lo que depende del calendario del estudio (hora existente, no pasada, a menos de N días, sin cruzar
 * la medianoche) y se calcula el fin conservando la duración. El resto —estado de la clase, sala del estudio, mapa,
 * aforo y la escritura— lo decide `public.mover_clase_gestion` en UNA transacción bajo el cerrojo de la clase que usa
 * `reservar_plaza`, así que una reserva concurrente no se cuela entre la comprobación y el cambio.
 */
export async function moverClaseGestion(
  p: {
    studioId: string; sesionId: string; fecha?: string | null; hora?: string | null; salaId?: string | null;
    duracionMin?: number | null;
    /** La clase es de una serie y se cambia SOLO esta. */
    soloEsta?: boolean;
  },
  ahoraMs: number = Date.now(),
): Promise<ResultadoMoverClase> {
  const admin = adminOLanza();
  const conHora = !!(p.fecha || p.hora);
  if (conHora && !(p.fecha && p.hora)) return { ok: false, status: 400, error: 'Elige el día y la hora.' };
  const duracion = p.duracionMin ?? null;
  if (duracion != null && !(Number.isInteger(duracion) && duracion >= 5 && duracion <= 480)) {
    return { ok: false, status: 400, error: 'La duración va de 5 minutos a 8 horas.' };
  }
  if (!conHora && !p.salaId && duracion == null) return { ok: false, status: 400, error: 'No hay nada que cambiar.' };

  let nuevoInicio: string | null = null;
  let nuevoFin: string | null = null;
  if (conHora || duracion != null) {
    // La duración sale de la fila (solo lectura: nada se decide con ella salvo el fin).
    const { data, error } = await admin.from('sesiones').select('inicio, fin')
      .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
    if (error) throw error;
    // De otro estudio responde igual que si no existiera.
    if (!data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
    const ses = data as { inicio: string; fin: string };
    const instante = conHora ? instanteEnEstudio(p.fecha!, p.hora!) : ses.inicio;
    if (!instante) return { ok: false, status: 400, error: 'Elige un día y una hora que existan.' };
    const ms = Date.parse(instante);
    if (conHora) {
      if (ms <= ahoraMs) return { ok: false, status: 400, error: 'Esa hora ya ha pasado: una clase solo se mueve a una hora por venir.' };
      if (ms > ahoraMs + MAX_DIAS_ANTELACION_NUEVA_CLASE * 86_400_000) {
        return { ok: false, status: 400, error: `Como mucho con ${MAX_DIAS_ANTELACION_NUEVA_CLASE} días de antelación.` };
      }
    }
    const duracionMs = duracion != null ? duracion * 60_000 : Date.parse(ses.fin) - Date.parse(ses.inicio);
    nuevoInicio = instante;
    nuevoFin = new Date(ms + duracionMs).toISOString();
    if (fechaEnZona(nuevoFin) !== fechaEnZona(instante)) {
      return { ok: false, status: 400, error: 'La clase terminaría pasada la medianoche: elige una hora antes.' };
    }
  }

  // Un interbloqueo que Postgres corta (40P01) revierte todo: repetir una vez es seguro.
  const { data: filas, error } = await conReintentoPorInterbloqueo(() => admin.rpc('mover_clase_gestion', {
    p_studio_id: p.studioId, p_sesion_id: p.sesionId,
    p_inicio: nuevoInicio, p_fin: nuevoFin, p_sala_id: p.salaId ?? null,
    // Solo cuando hace falta: así una clase puntual se mueve igual con la función anterior a la 20261228140000.
    ...(p.soloEsta ? { p_solo_esta: true } : {}),
  }));
  if (error) {
    if (p.soloEsta && error.code === 'PGRST202') {
      return { ok: false, status: 409, error: 'Todavía no se puede cambiar desde el móvil la hora ni la sala de una clase de serie. Hazlo desde el panel en el ordenador.' };
    }
    const traducido = traducirErrorMover(error.message ?? '', error.code);
    if (traducido) return traducido;
    throw error;
  }
  const r = (filas as Array<{ cambio_hora: boolean; cambio_sala: boolean; aforo_ajustado: boolean; nuevo_inicio: string }> | null)?.[0];
  if (!r) throw new Error('mover_clase_gestion no devolvió fila');
  const sinCambios = !r.cambio_hora && !r.cambio_sala;
  return {
    ok: true, sesionId: p.sesionId, inicio: r.nuevo_inicio, cambioHora: r.cambio_hora, cambioSala: r.cambio_sala,
    aforoAjustado: r.aforo_ajustado, sinCambios,
  };
}


export type ResultadoAforoClase =
  | { ok: true; sesionId: string; aforo: number; anterior: number; ocupadas: number; enEspera: number; sinCambios: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string; requiereConfirmacion?: AvisoAforo };

/**
 * Cambia el aforo de UNA clase, también si es de una serie (el trigger `sesiones_marcar_excepcion` la deja como excepción y
 * las demás no se tocan). Es el mismo cambio que «Guardar solo esta clase» del calendario: no cancela reservas ni mueve a
 * nadie de la lista de espera. Como allí, se puede dejar por debajo de lo reservado o por encima de la sala, confirmándolo.
 *
 * Carrera con una reserva: todo lo que da plaza bloquea la fila de la clase (`for update`), así que la escritura de aquí
 * espera a la que esté en marcha y las siguientes ya ven el aforo nuevo. Por eso se vuelve a contar DESPUÉS de escribir:
 * si ha entrado alguien que nadie ha aceptado, se deja el aforo como estaba y se pide confirmar.
 */
export async function cambiarAforoClaseGestion(
  p: { studioId: string; sesionId: string; aforo: unknown; aceptadas?: number | null },
  ahoraMs: number = Date.now(),
): Promise<ResultadoAforoClase> {
  if (!aforoValido(p.aforo)) return { ok: false, status: 400, error: 'Escribe un número de plazas entre 1 y 500.' };
  const aforo = p.aforo;
  const admin = adminOLanza();
  const { data, error } = await admin.from('sesiones').select('inicio, sala_id, aforo_maximo, cancelada, es_excepcion')
    .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  const ses = data as { inicio: string; sala_id: string | null; aforo_maximo: number; cancelada: boolean | null; es_excepcion: boolean | null };
  if (ses.cancelada) return { ok: false, status: 409, error: 'Esa clase está cancelada.' };
  if (Date.parse(ses.inicio) <= ahoraMs) return { ok: false, status: 409, error: 'Esta clase ya ha empezado: no se cambia.' };
  // Lo de antes de escribir, apartado: es a lo que se vuelve si hay que deshacer.
  const { aforo_maximo: anterior, es_excepcion: eraExcepcion } = ses;

  const sala = ses.sala_id
    ? await admin.from('salas').select('capacidad').eq('id', ses.sala_id).eq('studio_id', p.studioId).maybeSingle()
    : { data: null, error: null };
  if (sala.error) throw sala.error;
  const contar = async () => {
    const { data: filas, error: e } = await admin.from('reservas').select('estado').eq('studio_id', p.studioId).eq('sesion_id', p.sesionId);
    if (e) throw e;
    const estados = ((filas ?? []) as { estado: string }[]).map((r) => r.estado);
    return { ocupadas: estados.filter((x) => ocupaPlaza(x)).length, enEspera: estados.filter((x) => x === 'LISTA_ESPERA').length };
  };
  const { ocupadas, enEspera } = await contar();
  const hecho = { ok: true as const, sesionId: p.sesionId, aforo, anterior, ocupadas, enEspera };
  if (aforo === anterior) return { ...hecho, sinCambios: true };

  const aceptadas = p.aceptadas ?? null;
  const aviso: AvisoAforo = { ocupadas, aforo, capacidadSala: (sala.data as { capacidad: number | null } | null)?.capacidad ?? null };
  const pedir = (a: AvisoAforo) => ({ ok: false as const, status: 409 as const, error: 'Confirma el cambio de aforo.', requiereConfirmacion: a });
  if (faltaConfirmarAforo(aviso, aceptadas)) return pedir(aviso);

  const escribir = (cambios: Record<string, unknown>, desde: number) => admin.from('sesiones').update(cambios)
    .eq('id', p.sesionId).eq('studio_id', p.studioId).eq('aforo_maximo', desde).eq('cancelada', false)
    .gt('inicio', new Date(ahoraMs).toISOString()).select('id');
  const { data: escritas, error: errorEscritura } = await escribir({ aforo_maximo: aforo }, anterior);
  if (errorEscritura) throw errorEscritura;
  if (!escritas?.length) return { ok: false, status: 409, error: 'La clase ha cambiado mientras guardabas. Vuelve a abrirla.' };
  // Subirlo no puede dejar a nadie fuera.
  if (aforo > anterior) return { ...hecho, sinCambios: false };

  const despues = await contar();
  const ahora = { ...aviso, ocupadas: despues.ocupadas };
  if (despues.ocupadas === ocupadas || !faltaConfirmarAforo(ahora, aceptadas ?? ocupadas)) return { ...hecho, ...despues, sinCambios: false };
  const { data: vueltas, error: errorVuelta } = await escribir({ aforo_maximo: anterior }, aforo);
  if (errorVuelta || !vueltas?.length) {
    console.error('[gestion/clase:aforo] no se pudo deshacer', errorVuelta?.message);
    return {
      ok: false, status: 409,
      error: `Ha entrado una reserva mientras guardabas: la clase ha quedado con ${aforo} plazas y ${despues.ocupadas} reservas. Revisa el aforo.`,
    };
  }
  // El trigger ha marcado la clase como excepción de su serie al cambiar y al volver: se deja como estaba. Si fallara, solo
  // queda marcada de más.
  if (eraExcepcion === false) {
    const { error: e } = await admin.from('sesiones').update({ es_excepcion: false }).eq('id', p.sesionId).eq('studio_id', p.studioId);
    if (e) console.error('[gestion/clase:aforo] no se pudo restaurar la marca de serie', e.message);
  }
  return pedir(ahora);
}

export type ResultadoTipoClase =
  | { ok: true; sesionId: string; tipo: string; sinCambios: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * Cambia el tipo (el nombre) de UNA clase. El tipo decide con qué bono o créditos se reserva, así que con alguien
 * apuntado o esperando no se cambia: habría que decidir qué pasa con lo que ya ha gastado. No se toca ninguna reserva.
 * Se vuelve a contar después de escribir; si ha entrado alguien, se deja como estaba.
 */
export async function cambiarTipoClaseGestion(
  p: { studioId: string; sesionId: string; tipoClaseId: string },
  ahoraMs: number = Date.now(),
): Promise<ResultadoTipoClase> {
  const admin = adminOLanza();
  const [clase, tipo] = await Promise.all([
    admin.from('sesiones').select('inicio, tipo_clase_id, cancelada, es_excepcion').eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle(),
    admin.from('tipos_clase').select('nombre, archivado_en').eq('id', p.tipoClaseId).eq('studio_id', p.studioId).maybeSingle(),
  ]);
  if (clase.error) throw clase.error;
  if (tipo.error) throw tipo.error;
  if (!clase.data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  const ses = clase.data as { inicio: string; tipo_clase_id: string; cancelada: boolean | null; es_excepcion: boolean | null };
  if (ses.cancelada) return { ok: false, status: 409, error: 'Esa clase está cancelada.' };
  if (Date.parse(ses.inicio) <= ahoraMs) return { ok: false, status: 409, error: 'Esta clase ya ha empezado: no se cambia.' };
  const t = tipo.data as { nombre: string | null; archivado_en: string | null } | null;
  if (!t || t.archivado_en) return { ok: false, status: 404, error: 'Ese tipo de clase ya no está disponible.' };
  const hecho = { ok: true as const, sesionId: p.sesionId, tipo: t.nombre || 'Clase' };
  if (ses.tipo_clase_id === p.tipoClaseId) return { ...hecho, sinCambios: true };

  const hayApuntadas = async () => {
    const { data, error } = await admin.from('reservas').select('id').eq('studio_id', p.studioId)
      .eq('sesion_id', p.sesionId).neq('estado', 'CANCELADA').limit(1);
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  };
  const conReservas = {
    ok: false as const, status: 409 as const,
    error: 'Esta clase tiene reservas y el tipo decide con qué bono se paga: no se cambia. Cancélala y crea otra, o quita antes las reservas.',
  };
  if (await hayApuntadas()) return conReservas;

  const escribir = (a: string, desde: string) => admin.from('sesiones').update({ tipo_clase_id: a })
    .eq('id', p.sesionId).eq('studio_id', p.studioId).eq('tipo_clase_id', desde).eq('cancelada', false)
    .gt('inicio', new Date(ahoraMs).toISOString()).select('id');
  const { data: escritas, error } = await escribir(p.tipoClaseId, ses.tipo_clase_id);
  if (error) throw error;
  if (!escritas?.length) return { ok: false, status: 409, error: 'La clase ha cambiado mientras guardabas. Vuelve a abrirla.' };
  if (!(await hayApuntadas())) return { ...hecho, sinCambios: false };
  const { data: vueltas, error: errorVuelta } = await escribir(ses.tipo_clase_id, p.tipoClaseId);
  if (errorVuelta || !vueltas?.length) {
    console.error('[gestion/clase:tipo] no se pudo deshacer', errorVuelta?.message);
    return { ok: false, status: 409, error: 'Ha entrado una reserva mientras guardabas y la clase ha quedado con el tipo nuevo. Revísala.' };
  }
  if (ses.es_excepcion === false) {
    const { error: e } = await admin.from('sesiones').update({ es_excepcion: false }).eq('id', p.sesionId).eq('studio_id', p.studioId);
    if (e) console.error('[gestion/clase:tipo] no se pudo restaurar la marca de serie', e.message);
  }
  return conReservas;
}

const ESTADOS_ACTIVOS = ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'];
/** Asistencia ya registrada (check-in anticipado, «Ha venido», «No vino»): en una clase futura que se cancela se CORRIGE. */
const ESTADOS_ASISTENCIA = ['ASISTIDA', 'NO_ASISTIO'];
const ESTADOS_A_CANCELAR = [...ESTADOS_ACTIVOS, ...ESTADOS_ASISTENCIA];

export interface CorreccionAsistencias {
  /** Reservas que estaban ASISTIDA y pasan a canceladas. */
  asistencias: number;
  /** Reservas que estaban NO_ASISTIO («No vino») y pasan a canceladas. */
  noVino: number;
  /** Penalizaciones de no-show con recibo que se anularon sin cobrar. */
  penalizacionesAnuladas: number;
  /** Penalizaciones con un cobro en marcha: una persona decide (no se tocan). */
  penalizacionesEnCurso: number;
  /** Penalizaciones ya cobradas: hay que reembolsarlas a mano (no se devuelve dinero solo). */
  penalizacionesCobradas: number;
  /** Asistencias que NO se pudieron corregir (siguen como estaban): una persona las revisa. */
  sinCorregir: number;
  filas: { reservaId: string; socioId: string | null; estadoPrevio: string; penalizacion: string | null }[];
}

export type ResultadoCancelarClase =
  | {
    ok: true; sesionId: string; reservasCanceladas: number; porCorreo: number; sinCorreo: number; correoFallido: number;
    bonosSinDevolver: number; rezagadas: number;
    /** Reservas de una plataforma (Wellhub) cuya visita ya estaba validada allí: la plataforma conserva el check-in; hay que avisarla. */
    plataformaConVisita: number;
    /** Asistencias registradas que se corrigieron al cancelar (vacío si no había ninguna). */
    correccion: CorreccionAsistencias;
  }
  | {
    ok: false; status: 403 | 404 | 409; error: string; claseCancelada?: boolean;
    /** La cancelación la debe hacer un rol con permiso de dinero (hay una penalización con recibo). Sin más detalle. */
    requiereRolConPermiso?: boolean;
    /** La clase tiene asistencias registradas: no se ha tocado nada; hace falta confirmar que se corrigen (`confirmarCorreccion`). */
    requiereConfirmacion?: { asistidas: number; noVino: number; penalizacionesConRecibo?: number; cobroEnCurso?: number };
  };

const MENSAJE_CORRECCION_PENDIENTE =
  'La clase se ha cancelado y avisado, pero no se han podido corregir las asistencias ya registradas. Abre la clase y pulsa «Completar la cancelación».';

const SIN_CORRECCION = (): CorreccionAsistencias => ({
  asistencias: 0, noVino: 0, penalizacionesAnuladas: 0, penalizacionesEnCurso: 0, penalizacionesCobradas: 0, sinCorregir: 0, filas: [],
});
function sumarCorreccion(a: CorreccionAsistencias, b: Partial<CorreccionAsistencias> | undefined): CorreccionAsistencias {
  if (!b) return a;
  return {
    asistencias: a.asistencias + (b.asistencias ?? 0), noVino: a.noVino + (b.noVino ?? 0),
    penalizacionesAnuladas: a.penalizacionesAnuladas + (b.penalizacionesAnuladas ?? 0),
    penalizacionesEnCurso: a.penalizacionesEnCurso + (b.penalizacionesEnCurso ?? 0),
    penalizacionesCobradas: a.penalizacionesCobradas + (b.penalizacionesCobradas ?? 0),
    sinCorregir: Math.max(a.sinCorregir, b.sinCorregir ?? 0),
    filas: [...a.filas, ...(b.filas ?? [])],
  };
}

const MENSAJE_SOLO_ROL_CON_DINERO = 'Solicita a una persona autorizada que cancele esta clase.';

/** ¿Alguna reserva viva de esta clase (también una a la que se le quitó la falta: su penalización con recibo sigue ahí) tiene una penalización con recibo? Si no se puede leer, sí. */
async function hayPenalizacionConRecibo(admin: ReturnType<typeof adminOLanza>, studioId: string, sesionId: string): Promise<boolean> {
  const { data: rs, error } = await admin.from('reservas').select('id')
    .eq('studio_id', studioId).eq('sesion_id', sesionId).neq('estado', 'CANCELADA');
  if (error) return true;
  const ids = (rs ?? []).map(r => (r as { id: string }).id);
  if (!ids.length) return false;
  const { data, error: eP } = await admin.from('penalizaciones').select('id')
    .eq('studio_id', studioId).in('reserva_id', ids).not('recibo_id', 'is', null).limit(1);
  return !!eP || (data?.length ?? 0) > 0;
}

/**
 * Para quien mueve dinero, ANTES de confirmar: cuántas penalizaciones de la clase ya tienen recibo y, de ellas, cuántas tienen un
 * cobro en curso (enlace de pago, datáfono, tarjeta guardada, remesa o reintento armado). Solo cuenta, sin importes ni nombres.
 * Es información para decidir: la cancelación nunca devuelve dinero sola ni anula un recibo con rastro de cobro. Si no se puede
 * leer, no se inventa nada (`null`) y el texto avisa en general.
 */
async function resumenCobrosDeSesion(
  admin: ReturnType<typeof adminOLanza>, studioId: string, sesionId: string,
): Promise<{ conRecibo: number; enCurso: number } | null> {
  const { data: rs, error } = await admin.from('reservas').select('id')
    .eq('studio_id', studioId).eq('sesion_id', sesionId).neq('estado', 'CANCELADA');
  if (error) return null;
  const ids = (rs ?? []).map(r => (r as { id: string }).id);
  if (!ids.length) return { conRecibo: 0, enCurso: 0 };
  const { data: pens, error: eP } = await admin.from('penalizaciones').select('recibo_id')
    .eq('studio_id', studioId).in('reserva_id', ids).not('recibo_id', 'is', null);
  if (eP) return null;
  const reciboIds = [...new Set((pens ?? []).map(x => (x as { recibo_id: string }).recibo_id))];
  if (!reciboIds.length) return { conRecibo: 0, enCurso: 0 };
  const { data: recs, error: eR } = await admin.from('recibos')
    .select(`id, estado, ${COLUMNAS_COBRO_EN_MARCHA.join(', ')}`).eq('studio_id', studioId).in('id', reciboIds);
  if (eR) return null;
  const filas = (recs ?? []) as unknown as Record<string, unknown>[];
  const enCurso = filas.filter(r => r.estado === 'EN_CURSO' || COLUMNAS_COBRO_EN_MARCHA.some(c => r[c] != null)).length;
  return { conRecibo: reciboIds.length, enCurso };
}

/** Reservas corregidas que vienen de una plataforma y cuya visita ya estaba validada allí (la plataforma no se entera sola). */
async function contarPlataformaConVisita(admin: ReturnType<typeof adminOLanza>, studioId: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { count, error } = await admin.from('reservas').select('id', { count: 'exact', head: true })
    .eq('studio_id', studioId).in('id', ids).eq('origen', 'WELLHUB').eq('estado_externo', 'CheckedIn');
  return error ? 0 : (count ?? 0);
}

/**
 * Reservas ya corregidas cuya respuesta se perdió y que son IMPORTADAS (sin consumo rastreado, no de plaza fija) con la
 * política de devolver el bono: la RPC dejó la señal `LEGADO_SIN_RASTRO` en una respuesta que ya no existe y su bono no se
 * adivina aquí. Se cuentan para avisar de que hay que devolverlo a mano; no se devuelve nada por suposición.
 */
async function contarLegadoSinDevolver(admin: ReturnType<typeof adminOLanza>, studioId: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { data: st } = await admin.from('studios').select('cancelacion_clase_devuelve_bono').eq('id', studioId).maybeSingle();
  if ((st as { cancelacion_clase_devuelve_bono?: boolean | null } | null)?.cancelacion_clase_devuelve_bono === false) return 0;
  const { data, error } = await admin.from('reservas').select('id, bono_consumo_rastreado, bono_devuelto_en')
    .eq('studio_id', studioId).in('id', ids);
  if (error) return 0;
  return (data ?? []).filter(r => {
    const f = r as { id: string; bono_consumo_rastreado: boolean | null; bono_devuelto_en: string | null };
    return f.bono_consumo_rastreado !== true && !esReservaPlazaFija(f.id) && !f.bono_devuelto_en;
  }).length;
}

const ESTADOS_ASISTENCIA_PREVIOS = ['ASISTIDA', 'NO_ASISTIO'];

/**
 * Tras una corrección confirmada cuya respuesta se perdió: reconstruye del historial lo corregido que no llegó al libro de
 * auditoría, lo anota y devuelve el recuento (con el desenlace de cada penalización leído de su estado actual). `null` si no hay
 * nada sin anotar: entonces no se inventa nada y la clase «ya está cancelada». No toca reservas, bonos ni dinero.
 */
async function recuperarCorreccionSinAnotar(
  admin: ReturnType<typeof adminOLanza>, studioId: string, sesionId: string,
  alCorregir?: (filas: FilaCorregida[]) => Promise<void>,
): Promise<CorreccionAsistencias | null> {
  const { data: ev, error } = await admin.from('reservas_eventos').select('reserva_id, socio_id, antes')
    .eq('studio_id', studioId).eq('sesion_id', sesionId).eq('operacion', 'UPDATE')
    .in('antes->>estado', ESTADOS_ASISTENCIA_PREVIOS).eq('despues->>estado', 'CANCELADA');
  if (error || !ev?.length) return null;
  const previo = new Map<string, { socioId: string | null; estadoPrevio: string }>();
  for (const e of ev as { reserva_id: string; socio_id: string | null; antes: { estado?: string } | null }[]) {
    if (e.antes?.estado) previo.set(e.reserva_id, { socioId: e.socio_id, estadoPrevio: e.antes.estado });
  }
  const ids = [...previo.keys()];
  const { data: anotadas, error: eLibro } = await admin.from('auditoria_estudio').select('fila_id')
    .eq('studio_id', studioId).eq('tabla', 'reservas').in('fila_id', ids)
    .eq('contexto->>accion', 'ASISTENCIA_CORREGIDA_POR_CANCELACION');
  if (eLibro) return null;
  const yaAnotadas = new Set((anotadas ?? []).map(a => (a as { fila_id: string }).fila_id));
  const faltan = ids.filter(id => !yaAnotadas.has(id));
  if (!faltan.length) return null;
  const { data: pens } = await admin.from('penalizaciones').select('reserva_id, estado')
    .eq('studio_id', studioId).eq('tipo', 'NO_SHOW').in('reserva_id', faltan);
  const estadoPen = new Map((pens ?? []).map(x => [(x as { reserva_id: string }).reserva_id, (x as { estado: string }).estado]));
  const desenlace = (e: string | undefined) =>
    e === 'COBRADA' ? 'COBRADA_REVISAR' : e === 'RECIBO_CREADO' || e === 'FALLIDA' ? 'EN_CURSO_REVISAR' : e === 'OMITIDA_REVERTIDA' ? 'ANULADA' : null;
  const filas: FilaCorregida[] = faltan.map(id => ({
    reservaId: id, socioId: previo.get(id)!.socioId, estadoPrevio: previo.get(id)!.estadoPrevio, penalizacion: desenlace(estadoPen.get(id)),
  }));
  if (alCorregir) { try { await alCorregir(filas); } catch { /* fail-open: el libro nunca bloquea */ } }
  const out = SIN_CORRECCION();
  for (const f of filas) {
    out.filas.push(f);
    if (f.estadoPrevio === 'NO_ASISTIO') out.noVino++; else out.asistencias++;
    if (f.penalizacion === 'ANULADA') out.penalizacionesAnuladas++;
    else if (f.penalizacion === 'EN_CURSO_REVISAR') out.penalizacionesEnCurso++;
    else if (f.penalizacion === 'COBRADA_REVISAR') out.penalizacionesCobradas++;
  }
  return out;
}

/**
 * Cancela UNA clase que aún no ha empezado: la marca cancelada (sin motivo de sistema = a mano, como en el panel), avisa
 * a clientas e instructora, cancela sus reservas liberando los derechos según la política del estudio y manda el correo.
 * Todo eso lo hace `cancelarSesionPorMinimoNoAlcanzado`, el mismo camino que ya usan el cron y los cierres: aquí solo se
 * comprueba la clase y se RECLAMA la cancelación de forma atómica (`update … where cancelada = false and inicio > ahora`),
 * de modo que dos toques a la vez no avisan ni devuelven dos veces: el segundo recibe un 409.
 *
 * El reclamo solo no basta: entre marcar la clase y cancelar sus reservas, una segunda petición ve lo mismo que dejaría
 * una cancelación cortada a medias y la «reanudaba» a la vez. Por eso toda la cancelación va bajo un cerrojo por clase
 * (el de `billing_checkout_locks`, genérico por clave); si el proceso muere, caduca solo y se puede reanudar.
 *
 * Si la clase queda cancelada pero no se pueden cancelar sus reservas, se dice (`claseCancelada`): no se calla ni se da por
 * hecho. Tras cancelar se hace un último barrido: una reserva que entrara en el último instante se cancela igual y se cuenta.
 */
type ParamsCancelarClase = {
    studioId: string; sesionId: string; confirmarCorreccion?: boolean;
    /**
     * ¿Quien cancela puede mover dinero (propietaria, recepción)? Solo entonces se anula el recibo de una penalización de
     * «No vino» sin rastro de cobro. La gerencia no mueve dinero: ahí el recibo se deja, se desarma su reintento y se señala.
     */
    puedeMoverDinero?: boolean;
    /** Se llama justo tras corregir las asistencias (antes de los correos): deja constancia en el libro de auditoría. Nunca debe lanzar. */
    alCorregir?: (filas: FilaCorregida[]) => Promise<void>;
};

export async function cancelarClaseGestion(
  p: ParamsCancelarClase,
  ahoraMs: number = Date.now(),
): Promise<ResultadoCancelarClase> {
  const admin = adminOLanza();
  const cerrojo = `gestion-cancelar:${p.studioId}:${p.sesionId}`;
  if (!(await reclamarCheckoutLock(admin, cerrojo, CADUCA_CERROJO_SEGUNDOS))) {
    return { ok: false, status: 409, error: 'La clase se está cancelando ahora mismo. Espera un momento y recarga.' };
  }
  try {
    return await cancelarConCerrojo(admin, p, ahoraMs);
  } finally {
    await liberarCheckoutLock(admin, cerrojo);
  }
}

/** Por encima de lo que puede tardar la función con sus correos: un proceso muerto no bloquea para siempre. */
const CADUCA_CERROJO_SEGUNDOS = 300;

async function cancelarConCerrojo(
  admin: Admin, p: ParamsCancelarClase, ahoraMs: number,
): Promise<ResultadoCancelarClase> {
  const { data, error } = await admin.from('sesiones').select('id, inicio, cancelada, cancelada_motivo, tipo_clase_id')
    .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
  if (error) throw error;
  // De otro estudio responde igual que si no existiera.
  if (!data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  const ses = data as { id: string; inicio: string; cancelada: boolean | null; cancelada_motivo: string | null; tipo_clase_id: string | null };
  // Anular o dejar marcado un recibo es mover dinero. Si alguna asistencia a corregir tiene una penalización con recibo, solo un rol
  // con permiso de dinero cancela la clase; la gerencia sigue cancelando las que no tienen recibo. Se decide AQUÍ, en el servidor y
  // ANTES de reclamar la clase (nada se toca si se niega), con el rol de la sesión; sin dato, se niega (falla cerrado). El mensaje es
  // neutro a propósito: ni importes ni cuántas ni de quién. Una carrera (el cobro crea el recibo justo después) la cierra la propia
  // corrección: sin permiso de dinero no anula nada, desarma y marca el recibo «sin reintentos» conservando el rastro.
  const yaCerrada = (ses.cancelada && !!ses.cancelada_motivo) || Date.parse(ses.inicio) <= ahoraMs;
  if (!yaCerrada && p.puedeMoverDinero !== true && await hayPenalizacionConRecibo(admin, p.studioId, p.sesionId)) {
    return { ok: false, status: 403, error: MENSAJE_SOLO_ROL_CON_DINERO, requiereRolConPermiso: true };
  }
  // Ya cancelada a mano pero con reservas vivas: una cancelación anterior se cortó a medias. Se REANUDA (los avisos y los
  // correos llevan clave de idempotencia, así que no se repiten); si no queda nada pendiente, es un 409 de verdad.
  let reanudar = false;
  if (ses.cancelada) {
    if (ses.cancelada_motivo) return { ok: false, status: 409, error: 'Esa clase ya está cancelada.' };
    const pend = await admin.from('reservas').select('id', { count: 'exact', head: true })
      .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).in('estado', ESTADOS_A_CANCELAR);
    if (pend.error) throw pend.error;
    if ((pend.count ?? 0) === 0) {
      // Nada pendiente: o ya estaba todo hecho, o la corrección SE CONFIRMÓ pero la respuesta se perdió y nadie llegó a anotarla.
      // Se recupera del historial de reservas (append-only, escrito en la misma transacción): lo corregido y aún sin anotar en el
      // libro de auditoría se anota ahora y se cuenta. Si no hay nada que recuperar, es un 409 de verdad.
      const recuperada = await recuperarCorreccionSinAnotar(admin, p.studioId, p.sesionId, p.alCorregir);
      // Y se vuelve a lanzar la corrección (idempotente): puede quedar una asistencia sin corregir, o un recibo de una reserva
      // que no era asistencia (CONFIRMADA con penalización) que la primera pasada no llegó a resolver. Si la RPC falla, la clase
      // está cancelada pero lo pendiente sigue sin hacerse: se dice, no es un «ya cancelada» sin más.
      const otra = await llamarCorregirAsistenciasDeSesion(admin, {
        studioId: p.studioId, sesionId: p.sesionId, puedeMoverDinero: p.puedeMoverDinero === true,
      }).catch(error => ({ ok: false as const, error }));
      if (!otra.ok) return { ok: false, status: 409, claseCancelada: true, error: MENSAJE_CORRECCION_PENDIENTE };
      let correccion = recuperada ?? SIN_CORRECCION();
      const nuevas: FilaCorregida[] = [];
      for (const c of otra.canceladas) {
        if (c.penalizacion === 'NO_CORREGIDA') { correccion = { ...correccion, sinCorregir: correccion.sinCorregir + 1 }; continue; }
        const f: FilaCorregida = { reservaId: c.reservaId, socioId: c.socioId, estadoPrevio: c.estadoPrevio, penalizacion: c.penalizacion ?? null };
        nuevas.push(f);
        correccion = { ...correccion, filas: [...correccion.filas, f] };
        if (c.estadoPrevio === 'NO_ASISTIO') correccion.noVino++; else if (c.estadoPrevio === 'ASISTIDA') correccion.asistencias++;
        if (c.penalizacion === 'ANULADA') correccion.penalizacionesAnuladas++;
        else if (c.penalizacion === 'EN_CURSO_REVISAR') correccion.penalizacionesEnCurso++;
        else if (c.penalizacion === 'COBRADA_REVISAR') correccion.penalizacionesCobradas++;
      }
      if (nuevas.length && p.alCorregir) { try { await p.alCorregir(nuevas); } catch { /* fail-open: el libro nunca bloquea */ } }
      if (recuperada || correccion.filas.length || correccion.sinCorregir) {
        return {
          ok: true, sesionId: p.sesionId, reservasCanceladas: 0, porCorreo: 0, sinCorreo: 0, correoFallido: 0,
          bonosSinDevolver: await contarLegadoSinDevolver(admin, p.studioId, correccion.filas.filter(f => f.estadoPrevio !== 'SOLO_PENALIZACION').map(f => f.reservaId)), rezagadas: 0, plataformaConVisita: 0, correccion,
        };
      }
      return { ok: false, status: 409, error: 'Esa clase ya está cancelada.' };
    }
    reanudar = true;
  }
  if (Date.parse(ses.inicio) <= ahoraMs) return { ok: false, status: 409, error: MENSAJE_CLASE_DADA };

  // Asistencias ya registradas en una clase que aún no ha empezado (check-in anticipado, «Ha venido» o «No vino»): NO se
  // bloquea la cancelación, se pide confirmar que se CORRIGEN (pasan a canceladas, el bono vuelve según la política del
  // estudio, la penalización sin cobrar se anula, el historial se conserva). Sin confirmar no se toca nada.
  if (!p.confirmarCorreccion) {
    const [asis, falt] = await Promise.all(ESTADOS_ASISTENCIA.map(estado =>
      admin.from('reservas').select('id', { count: 'exact', head: true })
        .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).eq('estado', estado)));
    if (asis.error) throw asis.error;
    if (falt.error) throw falt.error;
    const asistidas = asis.count ?? 0;
    const noVino = falt.count ?? 0;
    if (asistidas + noVino > 0) {
      return {
        ok: false, status: 409, error: 'Esta clase tiene asistencias registradas. Confirma para corregirlas y cancelarla.',
        requiereConfirmacion: {
          asistidas, noVino,
          // Solo quien mueve dinero ve el detalle de cobros (sin importes); la gerencia nunca llega aquí con un recibo de por medio.
          ...(p.puedeMoverDinero === true ? await resumenCobrosDeSesion(admin, p.studioId, p.sesionId).then(r =>
            r && r.conRecibo > 0 ? { penalizacionesConRecibo: r.conRecibo, cobroEnCurso: r.enCurso } : {}) : {}),
        },
      };
    }
  }

  // Reclamo atómico: solo una persona cancela. Con 0 filas, otra se adelantó (o la clase empezó entre medias).
  if (!reanudar) {
    const reclamo = await admin.from('sesiones')
      .update({ cancelada: true, cancelada_motivo: null })
      .eq('id', p.sesionId).eq('studio_id', p.studioId).or('cancelada.is.null,cancelada.eq.false')
      .gt('inicio', new Date(ahoraMs).toISOString())
      .select('id');
    if (reclamo.error) throw reclamo.error;
    if (!reclamo.data?.length) {
      return { ok: false, status: 409, error: 'La clase ha cambiado mientras la cancelabas. Recarga y vuelve a mirar.' };
    }
  }

  // Desde el reclamo la clase YA está cancelada: cualquier fallo se dice así, nunca como un 500 que invite a repetir a ciegas.
  let res: Awaited<ReturnType<typeof cancelarSesionPorMinimoNoAlcanzado>>;
  try {
    // Siempre con la corrección puesta: aunque no hubiera asistencias al preguntar, un check-in que se cuele entre el
    // reclamo y la cancelación se corrige igual (la clase cancelada futura no debe quedar con asistencias dentro).
    res = await cancelarSesionPorMinimoNoAlcanzado({
      studioId: p.studioId, sesionId: p.sesionId, motivo: 'estudio_cancela', corregirAsistencias: true,
      puedeMoverDinero: p.puedeMoverDinero === true, alCorregir: p.alCorregir,
    });
  } catch {
    return { ok: false, status: 409, error: 'La clase se ha cancelado pero no se han podido cancelar sus reservas. Abre la clase y pulsa «Completar la cancelación».', claseCancelada: true };
  }
  if (!('ok' in res)) {
    return { ok: false, status: 409, error: res.error, claseCancelada: res.claseCancelada === true };
  }
  // Las reservas activas se cancelaron, se liberaron y se avisaron, pero la corrección de las asistencias falló (se deshizo
  // entera: siguen como estaban). Se dice, no se da por hecho; volver a cancelar reanuda y la completa sin duplicar nada.
  if (res.correccionFallida) {
    return { ok: false, status: 409, error: MENSAJE_CORRECCION_PENDIENTE, claseCancelada: true };
  }

  // Último barrido: lo que haya entrado entre la cancelación y ahora (reservar no mira si la clase está cancelada).
  let rezagadas = 0;
  let correccion = sumarCorreccion(SIN_CORRECCION(), res.correccion);
  const { count, error: eRest } = await admin.from('reservas').select('id', { count: 'exact', head: true })
    .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).in('estado', ESTADOS_A_CANCELAR);
  if (eRest) {
    return { ok: false, status: 409, error: 'La clase se ha cancelado pero no se ha podido comprobar que no queden reservas. Abre la clase y pulsa «Completar la cancelación».', claseCancelada: true };
  }
  let rezagadasSinAviso = 0;
  let rezagadasFallos = 0;
  if ((count ?? 0) > 0) {
    const otra = await cancelarReservasDeSesion(admin, {
      studioId: p.studioId, sesionId: p.sesionId, tipoClaseId: ses.tipo_clase_id, motivo: 'estudio_cancela_clase',
      corregirAsistencias: true, puedeMoverDinero: p.puedeMoverDinero === true, alCorregir: p.alCorregir,
    });
    if (otra.ok && otra.correccionFallida) {
      return { ok: false, status: 409, error: MENSAJE_CORRECCION_PENDIENTE, claseCancelada: true };
    }
    if (otra.ok) {
      rezagadas = otra.canceladas; rezagadasSinAviso = otra.canceladas; rezagadasFallos = otra.fallos;
      correccion = sumarCorreccion(correccion, otra.correccion);
    }
    else return { ok: false, status: 409, error: 'La clase se ha cancelado pero no se han podido cancelar todas sus reservas.', claseCancelada: true };
  }

  return {
    ok: true, sesionId: p.sesionId,
    reservasCanceladas: (res.canceladas ?? 0) + rezagadas,
    porCorreo: res.correosEnviados ?? 0, sinCorreo: (res.sinCorreo ?? 0) + rezagadasSinAviso, correoFallido: res.correosFallidos ?? 0,
    bonosSinDevolver: (res.bonosSinDevolver ?? 0) + rezagadasFallos, rezagadas, correccion,
    plataformaConVisita: await contarPlataformaConVisita(admin, p.studioId, correccion.filas.filter(f => f.estadoPrevio !== 'SOLO_PENALIZACION').map(f => f.reservaId)),
  };
}
