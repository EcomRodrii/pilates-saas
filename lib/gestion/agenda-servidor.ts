import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { paginarTodo } from '@/lib/paginar-todo';
import { trocear } from '@/lib/trocear';
import { enTandas } from '@/lib/en-tandas';
import {
  contarReservasPorClase, fechaEnZona, horaEnZona, type ClaseQueDa,
} from '@/lib/student/agenda-instructora';

// Tentare Manager: la agenda del EQUIPO (propietaria, gerencia, recepción). SOLO lectura.
//
// Corre con service-role y la sede sale SIEMPRE de la sesión verificada en la ruta, nunca
// del body: cada consulta va acotada a `studio_id`.
//
// Qué NO devuelve, a propósito: nombres de clientas, pagos ni bonos. Solo recuentos. Por
// eso la app puede guardar esta agenda en el dispositivo para enseñarla sin conexión sin
// dejar datos personales en él. La lista con nombres va por `/api/gestion/lista`, que no
// se guarda.
//
// La instructora tiene su propia agenda (`lib/portal-instructora/agenda-servidor.ts`):
// las dos cuentan las plazas con `contarReservasPorClase` y pintan la hora igual.

/** Una clase del estudio en la agenda de Manager. */
export interface ClaseGestion extends Omit<ClaseQueDa, 'baja'> {
  /** Quién la imparte. `null` si no tiene a nadie asignado. */
  instructora: string | null;
}

interface FilaSesion {
  id: string; inicio: string; fin: string; aforo_maximo: number;
  cancelada: boolean | null; tipo_clase_id: string | null; sala_id: string | null; instructor_id: string | null;
}

/**
 * Manager pide un día o una semana. Con la ventana de margen son ~10 días: el tope de clases (el de PostgREST)
 * sobra hasta para un estudio con 100 clases diarias. Un mes entero ya no cabría sin paginar.
 */
export const MAX_DIAS_AGENDA_GESTION = 7;
const MAX_CLASES = 1000;
/** Ids por `.in()`: la lista va en la URL (ver `lib/trocear.ts`). */
const IDS_POR_CONSULTA = 150;

type FilaReserva = { sesion_id: string; estado: string };

/**
 * Las reservas que ocupan plaza o esperan, de todas las clases: troceando los ids y paginando cada trozo. Sin eso,
 * una semana de un estudio grande pasa de las 1.000 filas y los recuentos saldrían bajos sin avisar.
 */
async function reservasDeClases(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, studioId: string, ids: string[],
): Promise<FilaReserva[]> {
  const trozos = await enTandas(trocear(ids, IDS_POR_CONSULTA), 4, async (trozo) => {
    // `.order('id')`: paginar con `.range()` sin orden total repite o salta filas.
    const r = await paginarTodo<FilaReserva>((desde, hasta) => admin.from('reservas').select('sesion_id, estado')
      .eq('studio_id', studioId).in('sesion_id', trozo).in('estado', ['CONFIRMADA', 'ASISTIDA', 'LISTA_ESPERA'])
      .order('id').range(desde, hasta));
    if (r.error) throw new Error(r.error.message);
    return r.data;
  });
  return trozos.flat();
}

export async function agendaDelEstudio(p: {
  studioId: string; desde: string; hasta: string;
}): Promise<{ clases: ClaseGestion[] }> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');

  // Ventana UTC holgada y el corte EXACTO por día en la zona del estudio (mismo criterio
  // que la agenda de la instructora: una clase de las 00:30 en Madrid empieza el día antes en UTC).
  const desdeUtc = new Date(`${p.desde}T00:00:00Z`);
  desdeUtc.setUTCDate(desdeUtc.getUTCDate() - 1);
  const hastaUtc = new Date(`${p.hasta}T00:00:00Z`);
  hastaUtc.setUTCDate(hastaUtc.getUTCDate() + 2);

  const { data: sesionesRaw, error } = await admin.from('sesiones')
    .select('id, inicio, fin, aforo_maximo, cancelada, tipo_clase_id, sala_id, instructor_id')
    .eq('studio_id', p.studioId)
    .gte('inicio', desdeUtc.toISOString()).lt('inicio', hastaUtc.toISOString())
    .order('inicio', { ascending: true }).limit(MAX_CLASES);
  if (error) throw error;

  const sesiones = ((sesionesRaw ?? []) as FilaSesion[]).filter((s) => {
    const f = fechaEnZona(s.inicio);
    return f >= p.desde && f <= p.hasta;
  });
  if (!sesiones.length) return { clases: [] };

  const ids = sesiones.map((s) => s.id);
  const unicos = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))];
  const tipoIds = unicos(sesiones.map((s) => s.tipo_clase_id));
  const salaIds = unicos(sesiones.map((s) => s.sala_id));
  const instructorIds = unicos(sesiones.map((s) => s.instructor_id));
  const vacio = Promise.resolve({ data: [] as unknown[], error: null });

  const [tipos, salas, instructoras, reservas] = await Promise.all([
    tipoIds.length
      ? admin.from('tipos_clase').select('id, nombre, color').eq('studio_id', p.studioId).in('id', tipoIds)
      : vacio,
    salaIds.length
      ? admin.from('salas').select('id, nombre').eq('studio_id', p.studioId).in('id', salaIds)
      : vacio,
    instructorIds.length
      ? admin.from('instructores').select('id, nombre').eq('studio_id', p.studioId).in('id', instructorIds)
      : vacio,
    reservasDeClases(admin, p.studioId, ids),
  ]);
  for (const r of [tipos, salas, instructoras]) if (r.error) throw r.error;

  const tipoPorId = new Map(((tipos.data ?? []) as Array<{ id: string; nombre: string; color: string | null }>)
    .map((t) => [t.id, t]));
  const salaPorId = new Map(((salas.data ?? []) as Array<{ id: string; nombre: string }>).map((s) => [s.id, s.nombre]));
  const nombrePorId = new Map(((instructoras.data ?? []) as Array<{ id: string; nombre: string | null }>)
    .map((i) => [i.id, i.nombre]));
  const ocupacion = contarReservasPorClase(reservas);

  const clases: ClaseGestion[] = sesiones.map((s) => {
    const tipo = s.tipo_clase_id ? tipoPorId.get(s.tipo_clase_id) : undefined;
    return {
      id: s.id,
      inicio: s.inicio,
      fin: s.fin,
      fecha: fechaEnZona(s.inicio),
      hora: horaEnZona(s.inicio),
      horaFin: horaEnZona(s.fin),
      tipo: tipo?.nombre || 'Clase',
      color: tipo?.color || null,
      sala: (s.sala_id && salaPorId.get(s.sala_id)) || null,
      aforo: s.aforo_maximo,
      confirmadas: ocupacion.get(s.id)?.ocupadas ?? 0,
      enEspera: ocupacion.get(s.id)?.enEspera ?? 0,
      cancelada: s.cancelada === true,
      instructora: (s.instructor_id && nombrePorId.get(s.instructor_id)) || null,
    };
  });
  return { clases };
}
