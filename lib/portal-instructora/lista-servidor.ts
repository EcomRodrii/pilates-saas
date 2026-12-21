import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { checkinPublico } from '@/lib/db/supabase-data-admin';
import { credencialesWellhub } from '@/lib/plataformas/wellhub/cliente';
import { validarAsistenciaWellhub } from '@/lib/plataformas/wellhub/servidor';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import {
  estadoEnLista, fechaEnZona, horaEnZona, nombresParaLista, ordenarLista, puedePasarLista,
  type AlumnaEnLista, type EstadoEnLista, type ListaDeClase,
} from '@/lib/student/agenda-instructora';

// Pasar lista desde la app del estudio: la instructora ve quién tiene plaza en
// SU clase y marca quién ha venido.
//
// ⚠️ Solo «Asistió» (decisión del 14-sep-2026). `NO_ASISTIO` dispara
// `trg_penalizacion_no_show`, que abre una penalización de dinero a la alumna:
// eso lo decide el estudio desde el panel. Aquí no hay ningún camino que escriba
// ese estado, ni para marcarlo ni para deshacerlo.
//
// Marcar reutiliza `checkinPublico`, el mismo check-in del pase y del kiosko:
// ASISTIDA + créditos de asistencia + premio de referido + logros y racha, en
// servidor. Deshacer hace lo mismo que el panel (`deshacerCheckin`): vuelve a
// CONFIRMADA, y el trigger `reservas_retirar_creditos_asistencia` (migración
// 20261214140000) retira los créditos de esa asistencia; si se vuelve a marcar,
// se dan una sola vez.
//
// Ojo con lo que se promete: la app no ESCRIBE `NO_ASISTIO`, pero una reserva
// que queda en CONFIRMADA en una clase terminada la convierte en no-show «sin
// comprobar» el barrido nocturno (`barrerNoShows`), igual que en el panel; ese
// no-show no se cobra salvo que el estudio lo active. Una asistencia que la
// instructora deshace queda anotada como ASISTENCIA_QUITADA (asistencia segura,
// migración 20261221130000): el check-in automático no se la vuelve a dar, el
// barrido la cierra como «sin comprobar» (nunca cobrable en clases sin lista) y
// queda en el libro de auditoría con su nombre.
//
// Service-role (la app no lee por RLS): la clase se busca SIEMPRE con
// `studio_id` + `instructor_id` del token, y la reserva, dentro de esa clase.
// De la alumna sale lo mínimo (RGPD): nombre e inicial del apellido.

interface FilaClase { id: string; inicio: string; fin: string; cancelada: boolean | null; tipo_clase_id: string | null }
interface Socia { nombre: string | null; apellidos: string | null }
interface FilaReserva {
  id: string; estado: string; socio_id: string | null; origen?: string | null; nombre_externo?: string | null;
  asistencia_origen?: string | null; spot_id?: string | null; socios: Socia | Socia[] | null;
}

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;
type ClaseDeInstructora = { studioId: string; instructorId: string; sesionId: string };

const NO_VINO = 'El estudio la ha marcado como que no vino. Si sí ha venido, díselo al estudio.';

function adminOLanza(): Admin {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');
  return admin;
}

async function suClase(admin: Admin, p: ClaseDeInstructora): Promise<FilaClase | null> {
  const { data, error } = await admin.from('sesiones').select('id, inicio, fin, cancelada, tipo_clase_id')
    .eq('id', p.sesionId).eq('studio_id', p.studioId).eq('instructor_id', p.instructorId).maybeSingle();
  if (error) throw error;
  return (data as FilaClase | null) ?? null;
}

/** Nombre de cada sitio (`spots`) del estudio; sin nombre, su número. */
async function nombresDeSitios(admin: Admin, studioId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unicos.length === 0) return new Map();
  const { data, error } = await admin.from('spots').select('id, nombre, numero').eq('studio_id', studioId).in('id', unicos);
  if (error) throw error;
  return new Map(((data ?? []) as { id: string; nombre: string | null; numero: number }[])
    .map((s) => [s.id, s.nombre?.trim() || `Sitio ${s.numero}`]));
}

/** La lista de una clase suya, o `null` si la clase no existe o no es suya (sin decir cuál). */
export async function listaDeClase(p: ClaseDeInstructora): Promise<ListaDeClase | null> {
  const admin = adminOLanza();
  const clase = await suClase(admin, p);
  if (!clase) return null;

  const [tipo, filas] = await Promise.all([
    (async () => {
      if (!clase.tipo_clase_id) return 'Clase';
      const { data, error } = await admin.from('tipos_clase').select('nombre')
        .eq('id', clase.tipo_clase_id).eq('studio_id', p.studioId).maybeSingle();
      if (error) throw error;
      return (data?.nombre as string | undefined) || 'Clase';
    })(),
    (async () => {
      // Sin `!inner`: las reservas de ClassPass/USC no tienen socia, y con el
      // join obligatorio desaparecían de la lista aunque ocupan plaza (el
      // contador de aforo sí las cuenta). Su nombre viene en `nombre_externo`.
      const { data, error } = await admin.from('reservas')
        .select('id, estado, socio_id, origen, nombre_externo, asistencia_origen, spot_id, socios(nombre, apellidos)')
        .eq('studio_id', p.studioId).eq('sesion_id', clase.id)
        .in('estado', ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO']);
      if (error) throw error;
      return (data ?? []) as unknown as FilaReserva[];
    })(),
  ]);

  // La máquina o sitio de cada una, si la clase los asigna: es lo que mira la instructora para saber dónde
  // va cada una. Solo el nombre del sitio, nada de la alumna.
  const sitios = await nombresDeSitios(admin, p.studioId, filas.map((f) => f.spot_id ?? null));

  type EnLista = Omit<AlumnaEnLista, 'nombre'> & { persona: { nombre: string | null; apellidos: string | null } };
  const enLista = filas.flatMap((f): EnLista[] => {
    const estado = estadoEnLista(f.estado);
    if (!estado) return [];
    const comun = {
      reservaId: f.id, estado,
      // Solo `SISTEMA` cambia lo que se ve («Automático», «Sin comprobar»); lo demás es una persona.
      origen: f.asistencia_origen === 'SISTEMA' ? 'SISTEMA' as const : f.asistencia_origen === 'PERSONA' ? 'PERSONA' as const : null,
      maquina: f.spot_id ? sitios.get(f.spot_id) ?? null : null,
    };
    if (!f.socio_id) {
      // De una plataforma: sin ficha a la que enlazar.
      return [{ ...comun, socioId: undefined, persona: { nombre: f.nombre_externo ?? null, apellidos: null } }];
    }
    const socia = Array.isArray(f.socios) ? f.socios[0] : f.socios;
    return [{ ...comun, socioId: f.socio_id, persona: { nombre: socia?.nombre ?? null, apellidos: socia?.apellidos ?? null } }];
  });
  const nombres = nombresParaLista(enLista.map((f) => f.persona));
  const alumnas: AlumnaEnLista[] = ordenarLista(
    enLista.map((f, i) => ({
      reservaId: f.reservaId, socioId: f.socioId, nombre: nombres[i], estado: f.estado, origen: f.origen, maquina: f.maquina,
    })),
  );

  return {
    clase: {
      id: clase.id,
      tipo,
      inicio: clase.inicio,
      fin: clase.fin,
      fecha: fechaEnZona(clase.inicio),
      hora: horaEnZona(clase.inicio),
      horaFin: horaEnZona(clase.fin),
      cancelada: clase.cancelada === true,
    },
    alumnas,
  };
}

export type ResultadoMarcar =
  /** `clase`: con ella la ruta da la clase por dada (solo al marcar «Asistió») y mide cuándo se pasó lista. */
  /** `cambio`: false si ya estaba así (doble toque, o lo marcó otra persona a la vez). */
  /** `aviso`: marcada, pero Wellhub no ha validado el check-in de su socia (el motivo, para enseñarlo). */
  | { ok: true; estado: EstadoEnLista; cambio: boolean; clase: { id: string; inicio: string }; aviso?: string }
  | { ok: false; status: 404 | 409; error: string };

/** Marca «Asistió» o lo deshace. Solo eso: nunca escribe `NO_ASISTIO`. */
export async function marcarAsistencia(
  p: ClaseDeInstructora & { reservaId: string; accion: 'asistio' | 'deshacer'; /** Cuenta de la instructora, para el libro. */ userId?: string },
  ahoraMs: number = Date.now(),
): Promise<ResultadoMarcar> {
  const admin = adminOLanza();
  const clase = await suClase(admin, p);
  // Una clase ajena responde igual que una que no existe.
  if (!clase) return { ok: false, status: 404, error: 'No encontramos esta clase.' };
  const cancelada = clase.cancelada === true;
  if (!puedePasarLista({ inicio: clase.inicio, fin: clase.fin, cancelada }, ahoraMs)) {
    return { ok: false, status: 409, error: cancelada ? 'Esta clase está cancelada.' : 'La lista de esta clase no está abierta ahora.' };
  }

  const { data: reserva, error } = await admin.from('reservas').select('id, estado, origen, socio_id')
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('sesion_id', clase.id).maybeSingle();
  if (error) throw error;
  if (!reserva) return { ok: false, status: 404, error: 'Esta reserva ya no está en la clase.' };
  const actual = reserva.estado as string;
  const deLaClase = { id: clase.id, inicio: clase.inicio };

  if (p.accion === 'asistio') {
    // Idempotente: un doble toque no es un error.
    if (actual === 'ASISTIDA') return { ok: true, estado: 'asistio', cambio: false, clase: deLaClase };
    if (actual !== 'CONFIRMADA') {
      return { ok: false, status: 409, error: actual === 'NO_ASISTIO' ? NO_VINO : 'Esta reserva ya no está confirmada.' };
    }
    const r = await checkinPublico({ studioId: p.studioId, reservaId: p.reservaId });
    if ('error' in r) {
      // Recepción la ha marcado entre nuestra lectura y la suya: no es un error, ya está.
      const { data: ahora } = await admin.from('reservas').select('estado')
        .eq('id', p.reservaId).eq('studio_id', p.studioId).maybeSingle();
      if (ahora?.estado === 'ASISTIDA') return { ok: true, estado: 'asistio', cambio: false, clase: deLaClase };
      return { ok: false, status: 409, error: r.error ?? 'No se ha podido marcar la asistencia.' };
    }
    if ('yaEstaba' in r) return { ok: true, estado: 'asistio', cambio: false, clase: deLaClase };
    // Socia de Wellhub: pasar lista valida su check-in allí, que es lo que hace que
    // Wellhub pague la visita. El mismo dueño que el panel (lib/plataformas/wellhub/servidor.ts).
    const aviso = reserva.origen === 'WELLHUB'
      ? await validarAsistenciaWellhub(admin, credencialesWellhub(), { studioId: p.studioId, reservaId: p.reservaId })
      : null;
    return { ok: true, estado: 'asistio', cambio: true, clase: deLaClase, ...(aviso ? { aviso } : {}) };
  }

  if (actual === 'CONFIRMADA') return { ok: true, estado: 'por-marcar', cambio: false, clase: deLaClase };
  if (actual !== 'ASISTIDA') {
    return { ok: false, status: 409, error: actual === 'NO_ASISTIO' ? NO_VINO : 'Esta reserva ya no está en la clase.' };
  }
  // Compare-and-set: solo si sigue ASISTIDA. Si alguien la cambió a la vez
  // (el estudio desde el panel), no se pisa.
  const { data: cambiadas, error: eUpd } = await admin.from('reservas')
    .update({ estado: 'CONFIRMADA', check_in_en: null })
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('estado', 'ASISTIDA')
    .select('id');
  if (eUpd) throw eUpd;
  if (!cambiadas?.length) return { ok: false, status: 409, error: 'Alguien la ha cambiado a la vez. Ya ves cómo está ahora.' };
  // Una corrección de asistencia: al libro, como las del panel (el trigger no la ve, esto escribe con service-role).
  // Nunca lanza: la asistencia ya está corregida.
  if (p.userId) {
    await registrarAuditoriaServidor(admin, {
      sesion: { userId: p.userId, studioId: p.studioId, rol: 'INSTRUCTOR' },
      tabla: 'reservas', filaId: p.reservaId, operacion: 'UPDATE', socioId: (reserva.socio_id as string | null) ?? null,
      antes: { estado: 'ASISTIDA' }, despues: { estado: 'CONFIRMADA' },
      contexto: { accion: 'ASISTENCIA_DESHECHA', sesion_id: clase.id },
    });
  }
  return { ok: true, estado: 'por-marcar', cambio: true, clase: deLaClase };
}
