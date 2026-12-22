import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { instanteEnEstudio } from '@/lib/utils';
import { fechaEnZona } from '@/lib/student/agenda-instructora';
import { MAX_DIAS_ANTELACION_NUEVA_CLASE, type OpcionesNuevaClase } from '@/lib/student/nueva-clase';
import { crearClasePuntual, type ResultadoCrearClase } from '@/lib/portal-instructora/crear-clase-servidor';
import { mensajeSolapeEquipo } from '@/lib/gestion/clase-reglas';

// Tentare Manager (Fase 3a-1): el equipo (propietaria, manager, recepción) crea una clase PUNTUAL y mueve la hora o la
// sala de una clase puntual, desde el móvil. Lo estructural (series, plazas fijas, precios, cancelar) sigue en el panel.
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

/** Lo que puede elegir al crear: tipos activos, salas e instructoras que dan clase. */
export async function opcionesClaseGestion(p: { studioId: string }): Promise<OpcionesClaseGestion> {
  const admin = adminOLanza();
  const [tipos, salas, instructoras] = await Promise.all([
    // Con un tipo archivado no se programan clases nuevas (lo rechaza un trigger en `sesiones`).
    admin.from('tipos_clase').select('id, nombre, color, duracion_minutos, aforo_por_defecto')
      .eq('studio_id', p.studioId).is('archivado_en', null)
      .order('orden', { ascending: true, nullsFirst: false }).order('nombre', { ascending: true }),
    admin.from('salas').select('id, nombre, capacidad').eq('studio_id', p.studioId).order('nombre', { ascending: true }),
    admin.from('instructores').select('id, nombre, activo').eq('studio_id', p.studioId).order('nombre', { ascending: true }),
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
    instructoras: ((instructoras.data ?? []) as Array<{ id: string; nombre: string | null; activo: boolean | null }>)
      .filter((i) => i.activo !== false)
      .map((i) => ({ id: i.id, nombre: i.nombre || 'Instructora' })),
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

interface FilaSesion {
  id: string; inicio: string; fin: string; sala_id: string | null; aforo_maximo: number | null;
  cancelada: boolean | null; serie_id: string | null;
}

/** Mueve la hora y/o la sala de una clase puntual. `fecha`+`hora` van juntas; sin ninguna de las dos no cambia la hora. */
export async function moverClaseGestion(
  p: { studioId: string; sesionId: string; fecha?: string | null; hora?: string | null; salaId?: string | null },
  ahoraMs: number = Date.now(),
): Promise<ResultadoMoverClase> {
  const admin = adminOLanza();
  const conHora = !!(p.fecha || p.hora);
  if (conHora && !(p.fecha && p.hora)) return { ok: false, status: 400, error: 'Elige el día y la hora.' };
  if (!conHora && !p.salaId) return { ok: false, status: 400, error: 'No hay nada que cambiar.' };

  const { data, error } = await admin.from('sesiones')
    .select('id, inicio, fin, sala_id, aforo_maximo, cancelada, serie_id')
    .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
  if (error) throw error;
  // De otro estudio responde igual que si no existiera.
  if (!data) return { ok: false, status: 404, error: 'Esa clase ya no existe.' };
  const ses = data as FilaSesion;
  if (ses.cancelada) return { ok: false, status: 409, error: 'Esa clase está cancelada.' };
  if (ses.serie_id) {
    return { ok: false, status: 409, error: 'Esta clase es de una serie: cámbiala desde el panel para no desordenar las demás.' };
  }
  const inicioActualMs = Date.parse(ses.inicio);
  if (inicioActualMs <= ahoraMs) return { ok: false, status: 409, error: 'Esta clase ya ha empezado: no se mueve.' };

  // ── Hora
  let nuevoInicio = ses.inicio;
  let nuevoFin = ses.fin;
  if (conHora) {
    const instante = instanteEnEstudio(p.fecha!, p.hora!);
    if (!instante) return { ok: false, status: 400, error: 'Elige un día y una hora que existan.' };
    const ms = Date.parse(instante);
    if (ms <= ahoraMs) return { ok: false, status: 400, error: 'Esa hora ya ha pasado: una clase solo se mueve a una hora por venir.' };
    if (ms > ahoraMs + MAX_DIAS_ANTELACION_NUEVA_CLASE * 86_400_000) {
      return { ok: false, status: 400, error: `Como mucho con ${MAX_DIAS_ANTELACION_NUEVA_CLASE} días de antelación.` };
    }
    const duracionMs = Date.parse(ses.fin) - inicioActualMs;
    nuevoInicio = instante;
    nuevoFin = new Date(ms + duracionMs).toISOString();
    if (fechaEnZona(nuevoFin) !== p.fecha) {
      return { ok: false, status: 400, error: 'La clase terminaría pasada la medianoche: elige una hora antes.' };
    }
  }
  const cambioHora = Date.parse(nuevoInicio) !== inicioActualMs;

  // ── Sala
  let nuevaSala = ses.sala_id;
  let nuevoAforo = ses.aforo_maximo;
  let aforoAjustado = false;
  const cambioSala = !!p.salaId && p.salaId !== ses.sala_id;
  if (cambioSala) {
    const { data: sala, error: eSala } = await admin.from('salas').select('id, capacidad')
      .eq('id', p.salaId!).eq('studio_id', p.studioId).maybeSingle();
    if (eSala) throw eSala;
    if (!sala) return { ok: false, status: 404, error: 'Esa sala ya no está en el estudio.' };
    const capacidad = (sala as { capacidad: number | null }).capacidad;

    // Reservas vivas (las que ocupan sitio o lo esperan): con plaza asignada en el mapa de la sala de ANTES.
    const { data: vivas, error: eVivas } = await admin.from('reservas').select('estado, spot_id')
      .eq('studio_id', p.studioId).eq('sesion_id', ses.id).in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']);
    if (eVivas) throw eVivas;
    const filas = (vivas ?? []) as Array<{ estado: string; spot_id: string | null }>;
    if (filas.some((r) => r.spot_id)) {
      return { ok: false, status: 409, error: 'Hay plazas asignadas en el mapa de la sala: cambia la sala desde el panel para reasignarlas.' };
    }
    const confirmadas = filas.filter((r) => r.estado === 'CONFIRMADA').length;
    if (capacidad != null && confirmadas > capacidad) {
      return { ok: false, status: 409, error: `Esa sala tiene ${capacidad} plazas y la clase ya tiene ${confirmadas} reservas.` };
    }
    nuevaSala = p.salaId!;
    if (capacidad != null && nuevoAforo != null && nuevoAforo > capacidad) { nuevoAforo = capacidad; aforoAjustado = true; }
  }

  if (!cambioHora && !cambioSala) {
    return { ok: true, sesionId: ses.id, inicio: ses.inicio, cambioHora: false, cambioSala: false, aforoAjustado: false, sinCambios: true };
  }

  // Compare-and-set: se escribe SOLO lo que cambia y se exige que lo demás siga como se leyó. Si otra persona (el
  // panel) ha movido, cambiado de sala, tocado el aforo o cancelado entre la lectura y la escritura, no se pisa.
  const cambios: Record<string, unknown> = {};
  if (cambioHora) { cambios.inicio = nuevoInicio; cambios.fin = nuevoFin; }
  if (cambioSala) { cambios.sala_id = nuevaSala; if (aforoAjustado) cambios.aforo_maximo = nuevoAforo; }
  let q = admin.from('sesiones').update(cambios)
    .eq('id', ses.id).eq('studio_id', p.studioId).eq('cancelada', false).eq('inicio', ses.inicio).eq('fin', ses.fin);
  q = ses.sala_id === null ? q.is('sala_id', null) : q.eq('sala_id', ses.sala_id);
  q = ses.aforo_maximo === null ? q.is('aforo_maximo', null) : q.eq('aforo_maximo', ses.aforo_maximo);
  const { data: escrita, error: eUpd } = await q.select('id');
  if (eUpd) {
    if (eUpd.code === '23P01') return { ok: false, status: 409, error: mensajeSolapeEquipo(eUpd.message) };
    throw eUpd;
  }
  if (!escrita || escrita.length === 0) {
    return { ok: false, status: 409, error: 'Alguien ha cambiado esta clase a la vez. Vuelve a abrirla y revisa.' };
  }
  return { ok: true, sesionId: ses.id, inicio: nuevoInicio, cambioHora, cambioSala, aforoAjustado, sinCambios: false };
}
