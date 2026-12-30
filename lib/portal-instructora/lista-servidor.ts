import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { checkinPublico, huecoParaEspera } from '@/lib/db/supabase-data-admin';
import { credencialesWellhub } from '@/lib/plataformas/wellhub/cliente';
import { validarAsistenciaWellhub } from '@/lib/plataformas/wellhub/servidor';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import {
  estadoEnLista, fechaEnZona, horaEnZona, nombresParaLista, ordenarLista, puedePasarLista,
  type AlumnaEnLista, type EstadoEnLista, type ListaDeClase, type PersonaSinPlaza,
} from '@/lib/student/agenda-instructora';
import { estadoFila } from '@/lib/asistencia/lista-clase';
import { esPlataforma } from '@/lib/plataformas/catalogo';
import { reservasPorAprobarDe, type FilaReservaPorAprobar } from '@/lib/reservas-por-aprobar';
import { avisoAlQuitarNoShowParaRol } from '@/lib/asistencia/aviso-penalizacion';
import { accionPermitida, equipoPuedeTocarClase, noVinoYaPuede, type AccionLista } from '@/lib/gestion/actor-reglas';

// Pasar lista desde la app del estudio: la instructora ve quién tiene plaza en
// SU clase y marca quién ha venido.
//
// Tentare Manager (Fase 2, 21-dic-2026) usa este mismo módulo para el equipo
// (propietaria, gerencia y recepción) con un actor explícito, nunca con un
// `instructorId` opcional que, olvidado, abriría el estudio entero:
//   instructora  su clase (`instructor_id`), solo «Asistió» y deshacerlo, en la ventana de la lista.
//   equipo       cualquier clase de su sede; además «no vino», quitarlo y corregir tras el cierre,
//                como el panel (`lib/gestion/actor-reglas.ts`). Lo que el panel hace con su sesión y
//                la RLS se hace aquí con service-role, el mismo compare-and-set y el libro de auditoría.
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

interface FilaClase { id: string; inicio: string; fin: string; cancelada: boolean | null; tipo_clase_id: string | null; instructor_id: string | null; aforo_maximo: number; serie_id?: string | null }
interface Socia { nombre: string | null; apellidos: string | null }
interface FilaReserva {
  id: string; estado: string; socio_id: string | null; origen?: string | null; nombre_externo?: string | null;
  asistencia_origen?: string | null; spot_id?: string | null; socios: Socia | Socia[] | null;
  posicion_espera?: number | null; oferta_expira_en?: string | null; creado_en?: string | null;
}

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

/** Quién pasa lista. El tipo es obligatorio: decide qué clases ve y qué puede marcar. */
export type ActorLista =
  | { tipo: 'instructora'; studioId: string; instructorId: string; /** Para el libro. */ userId?: string }
  | {
    tipo: 'equipo'; studioId: string; rol: 'PROPIETARIO' | 'MANAGER' | 'RECEPCION'; userId: string;
    /** Ve importes (`puedeVerFinanzas`): decide si el aviso de una penalización los lleva. */
    verDinero: boolean;
  };
type ClaseDeActor = ActorLista & { sesionId: string };

const CON_PLAZA = ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO'];

const NO_VINO = 'El estudio la ha marcado como que no vino. Si sí ha venido, díselo al estudio.';

function adminOLanza(): Admin {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');
  return admin;
}

async function suClase(admin: Admin, p: ClaseDeActor): Promise<FilaClase | null> {
  const base = admin.from('sesiones').select('id, inicio, fin, cancelada, tipo_clase_id, instructor_id, aforo_maximo, serie_id')
    .eq('id', p.sesionId).eq('studio_id', p.studioId);
  const { data, error } = await (p.tipo === 'instructora' ? base.eq('instructor_id', p.instructorId) : base).maybeSingle();
  if (error) throw error;
  return (data as FilaClase | null) ?? null;
}

/** Las siguientes clases de la serie de una que ya ha empezado: la pasada no se cambia, esas sí. */
async function proximasDeLaSerie(admin: Admin, studioId: string, clase: FilaClase): Promise<{ id: string; fecha: string; hora: string }[]> {
  if (!clase.serie_id || Date.parse(clase.inicio) > Date.now()) return [];
  const { data, error } = await admin.from('sesiones').select('id, inicio')
    .eq('studio_id', studioId).eq('serie_id', clase.serie_id).eq('cancelada', false)
    .gt('inicio', new Date().toISOString()).order('inicio', { ascending: true }).limit(4);
  if (error) throw error;
  return ((data ?? []) as { id: string; inicio: string }[]).map((s) => ({ id: s.id, fecha: fechaEnZona(s.inicio), hora: horaEnZona(s.inicio) }));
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

async function quienLaDa(admin: Admin, studioId: string, clase: FilaClase): Promise<ListaDeClase['instructora']> {
  if (!clase.instructor_id) return null;
  const [persona, cubierta] = await Promise.all([
    admin.from('instructores').select('nombre').eq('id', clase.instructor_id).eq('studio_id', studioId).maybeSingle(),
    admin.from('sustituciones').select('id').eq('sesion_id', clase.id).eq('studio_id', studioId).eq('estado', 'confirmada').limit(1),
  ]);
  if (persona.error) throw persona.error;
  if (cubierta.error) throw cubierta.error;
  if (!persona.data) return null;
  return { id: clase.instructor_id, nombre: (persona.data.nombre as string | null) || 'Instructora', ...((cubierta.data ?? []).length > 0 ? { cubierta: true as const } : {}) };
}

/** Las reservas de toda la sede que esperan un sí o un no, en clases que aún no han empezado. Solo para el equipo. */
export async function porAprobarDelEstudio(studioId: string) {
  const { data, error } = await adminOLanza().from('reservas')
    .select('id, sesion_id, socio_id, estado, sesiones!inner(inicio, cancelada, tipos_clase(nombre)), socios(nombre, apellidos)')
    .eq('studio_id', studioId).eq('estado', 'PENDIENTE_APROBACION')
    .eq('sesiones.cancelada', false).gt('sesiones.inicio', new Date().toISOString())
    .limit(200);
  if (error) throw error;
  const filas = (data ?? []) as unknown as Array<FilaReservaPorAprobar & { id: string; socios: Socia | Socia[] | null }>;
  const persona = new Map(filas.map((f) => [f.id, Array.isArray(f.socios) ? f.socios[0] : f.socios]));
  const pendientes = reservasPorAprobarDe(filas, new Date());
  const nombres = nombresParaLista(pendientes.map((r) => ({
    nombre: persona.get(r.id)?.nombre ?? null, apellidos: persona.get(r.id)?.apellidos ?? null,
  })));
  return pendientes.map((r, i) => ({ reservaId: r.id, sesionId: r.sesionId, nombre: nombres[i], clase: r.clase, inicio: r.inicio }));
}

/** Lo que el equipo decide en la clase: la espera, por su orden, y lo que falta por aprobar, por orden de llegada. */
async function quienNoTienePlaza(
  admin: Admin, clase: FilaClase, filas: FilaReserva[],
): Promise<Pick<ListaDeClase, 'espera' | 'porAprobar' | 'hueco'>> {
  const de = (estado: string, orden: (f: FilaReserva) => number): PersonaSinPlaza[] => {
    const suyas = filas.filter((f) => f.estado === estado).sort((a, b) => orden(a) - orden(b));
    const personas = suyas.map((f) => {
      const socia = Array.isArray(f.socios) ? f.socios[0] : f.socios;
      return { nombre: socia?.nombre ?? f.nombre_externo ?? null, apellidos: socia?.apellidos ?? null };
    });
    const nombres = nombresParaLista(personas);
    return suyas.map((f, i) => ({
      reservaId: f.id, socioId: f.socio_id ?? undefined, nombre: nombres[i],
      ...(estado === 'LISTA_ESPERA' ? { ofertaHasta: f.oferta_expira_en ?? null } : {}),
    }));
  };
  const espera = de('LISTA_ESPERA', (f) => f.posicion_espera ?? Number.MAX_SAFE_INTEGER);
  const porAprobar = de('PENDIENTE_APROBACION', (f) => Date.parse(f.creado_en ?? '') || 0);
  const abierta = clase.cancelada !== true && Date.now() < Date.parse(clase.inicio);
  // Con dos plazas libres y una ya ofrecida, la otra se puede dar: las ofrecidas las descuenta `huecoParaEspera`.
  const alguienSinOferta = espera.some((e) => !e.ofertaHasta);
  // Sin poder contarlo no se ofrece: la pantalla no enseña el botón y no se promete un sitio que quizá no hay.
  const hueco = abierta && alguienSinOferta && 'hay' in await huecoParaEspera(admin, clase.id);
  return { espera, porAprobar, hueco };
}

/** La lista de una clase suya, o `null` si la clase no existe o no es suya (sin decir cuál). */
export async function listaDeClase(p: ClaseDeActor): Promise<ListaDeClase | null> {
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
      // Quien espera plaza o aprobación, solo para el equipo: la instructora ve a quien va a dar clase.
      const { data, error } = await admin.from('reservas')
        .select('id, estado, socio_id, origen, nombre_externo, asistencia_origen, spot_id, posicion_espera, oferta_expira_en, creado_en, socios(nombre, apellidos)')
        .eq('studio_id', p.studioId).eq('sesion_id', clase.id)
        .in('estado', p.tipo === 'equipo' ? [...CON_PLAZA, 'LISTA_ESPERA', 'PENDIENTE_APROBACION'] : CON_PLAZA);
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
      ...(p.tipo === 'equipo' && esPlataforma(f.origen) ? { plataforma: f.origen } : {}),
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
      reservaId: f.reservaId, socioId: f.socioId, nombre: nombres[i], estado: f.estado, origen: f.origen, maquina: f.maquina, plataforma: f.plataforma,
    })),
  );

  const delEquipo = p.tipo === 'equipo'
    ? await Promise.all([quienNoTienePlaza(admin, clase, filas), quienLaDa(admin, p.studioId, clase), proximasDeLaSerie(admin, p.studioId, clase)])
      .then(([sinPlaza, instructora, proximas]) => ({ ...sinPlaza, instructora, ...(proximas.length ? { proximas } : {}) }))
    : {};

  return {
    ...delEquipo,
    clase: {
      id: clase.id,
      tipo,
      inicio: clase.inicio,
      fin: clase.fin,
      fecha: fechaEnZona(clase.inicio),
      hora: horaEnZona(clase.inicio),
      horaFin: horaEnZona(clase.fin),
      cancelada: clase.cancelada === true,
      aforo: clase.aforo_maximo,
      ...(clase.serie_id ? { serie: true as const } : {}),
    },
    alumnas,
  };
}

export type ResultadoMarcar =
  /** `clase`: con ella la ruta da la clase por dada (solo al marcar «Asistió») y mide cuándo se pasó lista. */
  /** `cambio`: false si ya estaba así (doble toque, o lo marcó otra persona a la vez). */
  /** `aviso`: hecho, pero hay algo que saber (Wellhub no validó la visita; su penalización ya había movido dinero). */
  | { ok: true; estado: EstadoEnLista; cambio: boolean; clase: { id: string; inicio: string }; aviso?: string }
  | { ok: false; status: 404 | 409; error: string };

const CAMBIADA_A_LA_VEZ = 'Alguien la ha cambiado a la vez. Ya ves cómo está ahora.';

/** El estado de la reserva que deja cada acción, para reconocer el doble toque. */
const ESTADO_TRAS: Record<AccionLista, { db: string; lista: EstadoEnLista }> = {
  asistio: { db: 'ASISTIDA', lista: 'asistio' },
  deshacer: { db: 'CONFIRMADA', lista: 'por-marcar' },
  'no-vino': { db: 'NO_ASISTIO', lista: 'no-vino' },
  'quitar-no-vino': { db: 'CONFIRMADA', lista: 'por-marcar' },
};

/** Compare-and-set de la reserva: solo cambia si sigue como la vimos. `false` si alguien la cambió a la vez. */
async function cambiarEstado(admin: Admin, p: ClaseDeActor & { reservaId: string }, de: string, a: string): Promise<boolean> {
  const { data, error } = await admin.from('reservas')
    .update({ estado: a, check_in_en: null })
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('estado', de)
    .select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Lo que queda de su penalización al quitar un «no vino» (asistencia segura): si ya había recibo o cobro, el
 * trigger no lo toca y quien corrige tiene que saberlo. Se lee con service-role porque la RLS se la oculta a la
 * gerencia; el texto lleva importe solo para quien ve dinero. Nunca falla la corrección: sin aviso si no se lee.
 */
async function avisoDePenalizacion(admin: Admin, p: ClaseDeActor & { reservaId: string }): Promise<string | null> {
  if (p.tipo !== 'equipo') return null;
  const { data, error } = await admin.from('penalizaciones').select('estado, importe')
    .eq('studio_id', p.studioId).eq('reserva_id', p.reservaId).eq('tipo', 'NO_SHOW').maybeSingle();
  if (error || !data) return null;
  return avisoAlQuitarNoShowParaRol({ estado: String(data.estado), importe: Number(data.importe) }, p.verDinero);
}

/**
 * Marca o corrige una fila de la lista. La instructora: «Asistió» y deshacerlo (nunca escribe `NO_ASISTIO`).
 * El equipo, además: «no vino», quitarlo y marcar «Asistió» sobre una falta (corregir tras el cierre).
 */
export async function marcarAsistencia(
  p: ClaseDeActor & { reservaId: string; accion: AccionLista; respetaCorreccion?: boolean },
  ahoraMs: number = Date.now(),
): Promise<ResultadoMarcar> {
  const admin = adminOLanza();
  const clase = await suClase(admin, p);
  // Una clase ajena responde igual que una que no existe.
  if (!clase) return { ok: false, status: 404, error: 'No encontramos esta clase.' };
  const cancelada = clase.cancelada === true;
  const momento = { inicio: clase.inicio, fin: clase.fin, cancelada };
  const abierta = p.tipo === 'instructora' ? puedePasarLista(momento, ahoraMs) : equipoPuedeTocarClase(momento, ahoraMs);
  if (!abierta) {
    return { ok: false, status: 409, error: cancelada ? 'Esta clase está cancelada.' : 'La lista de esta clase no está abierta ahora.' };
  }

  const { data: reserva, error } = await admin.from('reservas').select('id, estado, origen, socio_id, asistencia_origen, asistencia_correccion')
    .eq('id', p.reservaId).eq('studio_id', p.studioId).eq('sesion_id', clase.id).maybeSingle();
  if (error) throw error;
  if (!reserva) return { ok: false, status: 404, error: 'Esta reserva ya no está en la clase.' };
  const actual = reserva.estado as string;
  const deLaClase = { id: clase.id, inicio: clase.inicio };
  const tras = ESTADO_TRAS[p.accion];

  // Idempotente: un doble toque (o lo marcó otra persona a la vez) no es un error.
  if (actual === tras.db) return { ok: true, estado: tras.lista, cambio: false, clase: deLaClase };

  const fila = estadoFila(actual, reserva.asistencia_origen as string | null);
  if (!fila || !accionPermitida(p.tipo, p.accion, fila)) {
    if (actual === 'NO_ASISTIO' && p.tipo === 'instructora') return { ok: false, status: 409, error: NO_VINO };
    return {
      ok: false, status: 409,
      error: p.accion === 'asistio' && p.tipo === 'instructora' ? 'Esta reserva ya no está confirmada.' : 'Esta reserva ya no está en la clase.',
    };
  }
  if (p.accion === 'no-vino' && !noVinoYaPuede(clase, ahoraMs)) {
    return { ok: false, status: 409, error: 'La clase aún no ha empezado: «No vino» se marca cuando ya ha empezado.' };
  }

  const libro = (accion: string, antes: string, despues: string) => (p.userId
    ? registrarAuditoriaServidor(admin, {
      sesion: { userId: p.userId, studioId: p.studioId, rol: p.tipo === 'instructora' ? 'INSTRUCTOR' : p.rol },
      tabla: 'reservas', filaId: p.reservaId, operacion: 'UPDATE', socioId: (reserva.socio_id as string | null) ?? null,
      antes: { estado: antes }, despues: { estado: despues },
      contexto: { accion, sesion_id: clase.id },
    })
    : Promise.resolve());

  if (p.accion === 'asistio') {
    // Sobre una falta (solo el equipo): UN solo cambio NO_ASISTIO → ASISTIDA. La penalización se retira en la
    // misma transacción (trigger) y un segundo toque no encuentra ya la falta: no duplica nada.
    const sobreFalta = actual === 'NO_ASISTIO';
    const r = await checkinPublico({ studioId: p.studioId, reservaId: p.reservaId, corrigeFalta: sobreFalta, respetaCorreccion: p.respetaCorreccion });
    if ('error' in r) {
      // Recepción la ha marcado entre nuestra lectura y la suya: no es un error, ya está.
      const { data: ahora } = await admin.from('reservas').select('estado')
        .eq('id', p.reservaId).eq('studio_id', p.studioId).maybeSingle();
      if (ahora?.estado === 'ASISTIDA') return { ok: true, estado: 'asistio', cambio: false, clase: deLaClase };
      return { ok: false, status: 409, error: sobreFalta ? CAMBIADA_A_LA_VEZ : (r.error ?? 'No se ha podido marcar la asistencia.') };
    }
    let avisoFalta: string | null = null;
    if (sobreFalta && 'corrigioFalta' in r && r.corrigioFalta) {
      await libro('NO_SHOW_QUITADO', 'NO_ASISTIO', 'ASISTIDA');
      avisoFalta = await avisoDePenalizacion(admin, p);
    }
    if ('yaEstaba' in r) return { ok: true, estado: 'asistio', cambio: false, clase: deLaClase };
    // Reponer una asistencia que alguien quitó es una corrección: queda apuntado quién. El check-in normal, no.
    if (reserva.asistencia_correccion === 'ASISTENCIA_QUITADA') await libro('ASISTENCIA_REPUESTA', 'CONFIRMADA', 'ASISTIDA');
    // Socia de Wellhub: pasar lista valida su check-in allí, que es lo que hace que
    // Wellhub pague la visita. El mismo dueño que el panel (lib/plataformas/wellhub/servidor.ts).
    const avisoWellhub = reserva.origen === 'WELLHUB'
      ? await validarAsistenciaWellhub(admin, credencialesWellhub(), { studioId: p.studioId, reservaId: p.reservaId })
      : null;
    const aviso = [avisoFalta, avisoWellhub].filter(Boolean).join(' ');
    return { ok: true, estado: 'asistio', cambio: true, clase: deLaClase, ...(aviso ? { aviso } : {}) };
  }

  if (p.accion === 'deshacer') {
    // Compare-and-set: solo si sigue ASISTIDA. Si alguien la cambió a la vez
    // (el estudio desde el panel), no se pisa.
    if (!await cambiarEstado(admin, p, 'ASISTIDA', 'CONFIRMADA')) return { ok: false, status: 409, error: CAMBIADA_A_LA_VEZ };
    // Una corrección de asistencia: al libro, como las del panel (el trigger no la ve, esto escribe con service-role).
    // Nunca lanza: la asistencia ya está corregida.
    await libro('ASISTENCIA_DESHECHA', 'ASISTIDA', 'CONFIRMADA');
    return { ok: true, estado: 'por-marcar', cambio: true, clase: deLaClase };
  }

  if (p.accion === 'no-vino') {
    // Como `marcarNoShow` del panel: la penalización la decide el trigger con las reglas del estudio.
    if (!await cambiarEstado(admin, p, 'CONFIRMADA', 'NO_ASISTIO')) return { ok: false, status: 409, error: CAMBIADA_A_LA_VEZ };
    await libro('NO_SHOW_MARCADO', 'CONFIRMADA', 'NO_ASISTIO');
    return { ok: true, estado: 'no-vino', cambio: true, clase: deLaClase };
  }

  // quitar-no-vino: como `revertirNoShow` del panel, con el aviso de lo que quede de su penalización.
  if (!await cambiarEstado(admin, p, 'NO_ASISTIO', 'CONFIRMADA')) return { ok: false, status: 409, error: CAMBIADA_A_LA_VEZ };
  await libro('NO_SHOW_QUITADO', 'NO_ASISTIO', 'CONFIRMADA');
  const aviso = await avisoDePenalizacion(admin, p);
  return { ok: true, estado: 'por-marcar', cambio: true, clase: deLaClase, ...(aviso ? { aviso } : {}) };
}
