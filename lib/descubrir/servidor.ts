import 'server-only';
// Los datos de «Descubrir» (app Tentare). Corre con service-role y lo lee cualquiera sin
// sesión: solo columnas con nombre, solo lo que ya es público en /reservar/<slug>, y nunca
// un estudio de demostración, con la página pública oculta, que haya quitado «Salir en la app» o sin
// montar (sin dirección, equipo o clases por delante: `faltaParaSalir`). Tampoco uno en pausa por abandono.
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { estudiosEnPausa } from '@/lib/publico/estudio-en-pausa';
import { pausadosParaDescubrir, sinPausados } from './pausa-publica.ts';
import { aforoApartadasDe, fetchPublicStudioData } from '@/lib/db/supabase-data-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { marcaDelEstudio } from '@/lib/app-nativa/icono-estudio';
import { MARCA_DE_FABRICA } from '@/lib/panel-marca';
import { planDePagoActivo } from '@/lib/billing/plan-de-pago-activo';
import { apartadasPorSesion, plazasLibresParaReservar } from '@/lib/booking-logic';
import { construirSlots } from '@/lib/reservar/construir-slots';
import { fotoPropia } from '@/lib/imagenes-por-defecto';
import { trocear } from '@/lib/trocear';
import type { Reserva } from '@/lib/types';
import { tarifasPublicas } from './ficha-google';
import { disciplinaDe, faltaParaSalir, fichaWebVisible, lugarDe, sinLosOcultos, type ClaseProxima, type Disciplina, type EstudioDescubrir, type FichaEstudio, type Novedad } from './modelo';
import { categoriasDe, type CategoriaDirectorio } from './portal';

const DIAS_LISTA = 7;
const DIAS_FICHA = 14;
/** Por estudio: de sobra para «hoy», «mañana» y las horas de la tarjeta. */
const TOPE_CLASES = 40;

const COLUMNAS_ESTUDIO = 'id, slug, nombre, direccion, ciudad, codigo_postal, logo_url, color_primario, imagen_bienvenida_url, descripcion, lat, lng, subscription_status';

interface FilaEstudio {
  id: string; slug: string; nombre: string | null; direccion: string | null; ciudad: string | null;
  codigo_postal: string | null; logo_url: string | null; color_primario: string | null; imagen_bienvenida_url: string | null;
  descripcion: string | null; lat: number | null; lng: number | null;
  /** El plan de Tentare: los que pagan salen «Recomendado» y delante (`planDePagoActivo`). */
  subscription_status: string | null;
}

function admin() {
  const a = getSupabaseAdmin();
  if (!a) throw new Error('Service role no configurada (SUPABASE_SERVICE_ROLE_KEY)');
  return a;
}

/** Su icono y su color; `null` si no ha elegido ninguno: el oliva de fábrica es la marca antigua de Tentare, no la suya. */
async function marcaDe(e: FilaEstudio): Promise<{ icono: string; color: string | null }> {
  const { icono, color } = await marcaDelEstudio({ ...e, nombre: e.nombre ?? e.slug });
  return { icono, color: color?.toLowerCase() === MARCA_DE_FABRICA.primary.toLowerCase() ? null : color };
}

/** Los estudios que pueden salir en el buscador. `slug` = solo ese. */
async function estudiosPublicos(slug?: string, ahora = new Date(), conPausados = false, pausadosLeidos?: ReadonlySet<string>): Promise<FilaEstudio[]> {
  const pausados = conPausados ? new Set<string>() : pausadosLeidos ?? await pausadosParaDescubrir(admin());
  // Los dos `!inner` dejan fuera a quien no tiene equipo o clases por delante; de cada uno basta una fila.
  let q = sinLosOcultos(admin().from('studios').select(`${COLUMNAS_ESTUDIO}, instructores!inner(id), sesiones!inner(id)`))
    .eq('instructores.activo', true)
    .gt('sesiones.inicio', ahora.toISOString())
    .not('sesiones.cancelada', 'is', true)
    .limit(1, { referencedTable: 'instructores' })
    .limit(1, { referencedTable: 'sesiones' })
    .order('id').limit(1000);
  if (!conPausados) q = sinPausados(q, pausados);
  if (slug) q = q.eq('slug', slug);
  const { data, error } = await q;
  if (error) throw new Error(`descubrir: estudios: ${error.message}`);
  const conClases = ((data ?? []) as unknown as FilaEstudio[])
    .filter((e) => fichaWebVisible({ id: e.id, conClases: true }, pausados, conPausados))
    .filter((e) => faltaParaSalir({ direccion: e.direccion, conEquipo: true, conClases: true }).length === 0);
  if (conClases.length > 0 || !conPausados || !slug) return conClases;
  return await fichaDeEstudioEnPausaSinClases(slug);
}

/**
 * Solo la ficha WEB de un estudio en pausa por abandono: sin clases por delante sigue enseñándose (con su
 * aviso y sin reservar). Mantiene todo lo demás: oculto, demo o quitado de la app siguen siendo 404, y un
 * estudio activo sin clases también. El buscador y la app no pasan por aquí (`conPausados` solo lo pide la web).
 */
async function fichaDeEstudioEnPausaSinClases(slug: string): Promise<FilaEstudio[]> {
  const { data, error } = await sinLosOcultos(admin().from('studios').select(`${COLUMNAS_ESTUDIO}, instructores!inner(id)`))
    .eq('instructores.activo', true)
    .limit(1, { referencedTable: 'instructores' })
    .eq('slug', slug)
    .limit(1);
  if (error) throw new Error(`descubrir: estudio en pausa: ${error.message}`);
  const filas = ((data ?? []) as unknown as FilaEstudio[])
    .filter((e) => faltaParaSalir({ direccion: e.direccion, conEquipo: true, conClases: true }).length === 0);
  if (filas.length === 0) return [];
  const pausados = await estudiosEnPausa(admin(), filas[0].id);
  return filas.filter((e) => fichaWebVisible({ id: e.id, conClases: false }, pausados, true));
}

/**
 * Esos estudios, para quien ya va a ellos o los sigue. Sin exigir clases por delante: un estudio
 * cerrado por vacaciones sigue pudiendo contar cuándo vuelve.
 *
 * Ocultar la página, quitarlo de la app o ser de demostración lo saca de cara a FUERA, no para su
 * propia gente (`miembroDe`): la Comunidad del portal ya les enseña lo mismo.
 */
async function estudiosConocidos(ids: string[], miembroDe: readonly string[]): Promise<FilaEstudio[]> {
  const suyos = ids.filter((id) => miembroDe.includes(id));
  const ajenos = ids.filter((id) => !miembroDe.includes(id));
  const respuestas = await Promise.all([
    ...(suyos.length ? [admin().from('studios').select(COLUMNAS_ESTUDIO).not('slug', 'is', null).in('id', suyos)] : []),
    ...(ajenos.length ? [sinLosOcultos(admin().from('studios').select(COLUMNAS_ESTUDIO)).in('id', ajenos)] : []),
  ]);
  const error = respuestas.find((r) => r.error)?.error;
  if (error) throw new Error(`descubrir: estudios: ${error.message}`);
  const pausados = await estudiosEnPausa(admin());
  return (respuestas.flatMap((r) => r.data ?? []) as unknown as FilaEstudio[]).filter((e) => !pausados.has(e.id));
}

/** El id de un estudio que puede salir en la app, o `null`. */
export async function estudioVisible(slug: string): Promise<string | null> {
  return (await estudiosPublicos(slug))[0]?.id ?? null;
}

/** Cuántas cuentas lo siguen: la cifra, nunca quiénes. `null` si no se puede contar (no se inventa un 0). */
export async function seguidoresDe(studioId: string): Promise<number | null> {
  const { count, error } = await admin().from('estudios_seguidos').select('studio_id', { count: 'exact', head: true }).eq('studio_id', studioId);
  if (error) console.error('[descubrir:seguidores]', error.message);
  return error ? null : count;
}

/**
 * Lo que esos estudios han sacado fuera. Si no se puede leer (o la columna aún no existe),
 * ninguna: las novedades nunca tumban la pantalla que las enseña.
 */
export async function novedadesDe(ids: string[], cuantas = 20, miembroDe: readonly string[] = []): Promise<Novedad[]> {
  if (!ids.length) return [];
  try {
    const visibles = new Map((await estudiosConocidos(ids, miembroDe)).map((e) => [e.id, e]));
    if (!visibles.size) return [];
    // Donde ya es alumna o del equipo, lo publicado «para todas» le llega aunque el estudio no lo
    // saque fuera (como en la Comunidad del portal). De los que solo sigue, únicamente lo de fuera.
    const suyos = [...visibles.keys()].filter((id) => miembroDe.includes(id));
    const ajenos = [...visibles.keys()].filter((id) => !miembroDe.includes(id));
    const filtro = [
      suyos.length ? `studio_id.in.(${suyos.join(',')})` : null,
      ajenos.length ? `and(studio_id.in.(${ajenos.join(',')}),visible_fuera.eq.true)` : null,
    ].filter(Boolean).join(',');
    const { data, error } = await admin().from('posts_comunidad')
      .select('id, studio_id, texto, imagen_url, creado_en, tipo, evento_fecha, evento_lugar')
      .in('studio_id', [...visibles.keys()])
      .eq('audiencia', 'TODAS')
      .or(filtro)
      .order('creado_en', { ascending: false }).limit(cuantas);
    if (error) throw new Error(error.message);
    const marcas = new Map(await Promise.all([...new Set((data ?? []).map((p) => p.studio_id as string))]
      .map(async (id) => [id, await marcaDe(visibles.get(id)!)] as const)));
    return (data ?? []).map((p) => {
      const e = visibles.get(p.studio_id as string)!;
      return {
        id: p.id as string,
        slug: e.slug,
        estudio: e.nombre ?? e.slug,
        ...marcas.get(e.id)!,
        texto: p.texto as string,
        imagen: (p.imagen_url as string | null) ?? null,
        fecha: p.creado_en as string,
        evento: p.tipo === 'EVENTO' && p.evento_fecha ? { fecha: p.evento_fecha as string, lugar: (p.evento_lugar as string | null) ?? null } : null,
      };
    });
  } catch (err) {
    console.error('[descubrir:novedades]', err);
    return [];
  }
}

export interface EstudioEnDirectorio {
  slug: string; nombre: string; ciudad: string | null; provincia: string | null; direccion: string | null; recomendado: boolean;
  foto: string | null; color: string | null; icono: string;
  categorias: CategoriaDirectorio[];
  clases: string[];
  sinClasesLeidas: boolean;
}

/** Los tipos de clase con alguna sesión por delante: de ellos salen las disciplinas y las fotos de /estudios. */
async function tiposQueSeDan(ids: string[], ahora: Date) {
  const tandas = await Promise.all(trocear(ids, 200).map((tanda) =>
    fetchAllRows<{ studio_id: string; nombre: string; foto_url: string | null }>('descubrir', 'tipos_clase', (de, a) =>
      admin().from('tipos_clase').select('id, studio_id, nombre, foto_url, sesiones!inner(id)').in('studio_id', tanda)
        .gt('sesiones.inicio', ahora.toISOString())
        .not('sesiones.cancelada', 'is', true)
        .limit(1, { referencedTable: 'sesiones' })
        .order('id').range(de, a))));
  // Sin ellos el directorio sale igual, solo que sin disciplinas: no vale la pena dejarlo en blanco.
  const fallo = tandas.find((t) => t.error)?.error;
  if (fallo) {
    console.error('[descubrir:directorio]', fallo.message);
    return null;
  }
  return tandas.flatMap((t) => t.data ?? []);
}

/** Los del buscador, sin horario: lo que necesita /estudios para enlazar sus fichas. */
export async function directorioDeEstudios(ahora = new Date(), pausadosLeidos?: ReadonlySet<string>): Promise<EstudioEnDirectorio[]> {
  const estudios = await estudiosPublicos(undefined, ahora, false, pausadosLeidos);
  const tipos = await tiposQueSeDan(estudios.map((e) => e.id), ahora);
  const lista = await Promise.all(estudios.map(async (e) => {
    const suyos = tipos?.filter((t) => t.studio_id === e.id) ?? [];
    return {
      slug: e.slug,
      nombre: e.nombre ?? e.slug,
      ...lugarDe(e.codigo_postal, e.ciudad),
      ...await marcaDe(e),
      direccion: e.direccion,
      foto: fotoPropia(e.imagen_bienvenida_url, ...suyos.map((t) => t.foto_url)),
      recomendado: planDePagoActivo(e.subscription_status),
      clases: suyos.map((t) => t.nombre),
      categorias: categoriasDe(suyos.map((t) => t.nombre)),
      sinClasesLeidas: !tipos,
    };
  }));
  // Los que pagan, primero (el orden se mantiene dentro de cada provincia en /estudios).
  return lista.sort((a, b) => Number(b.recomendado) - Number(a.recomendado));
}

export async function listarEstudios(ahora = new Date()): Promise<EstudioDescubrir[]> {
  const db = admin();
  const estudios = await estudiosPublicos(undefined, ahora);
  const ids = estudios.map((e) => e.id);
  if (!ids.length) return [];
  const hasta = new Date(ahora.getTime() + DIAS_LISTA * 86_400_000);

  const [tipos, sesiones] = await Promise.all([
    fetchAllRows<{ id: string; studio_id: string; nombre: string; foto_url: string | null }>('descubrir', 'tipos_clase', (de, a) =>
      db.from('tipos_clase').select('id, studio_id, nombre, foto_url').in('studio_id', ids).order('id').range(de, a)),
    fetchAllRows<{ id: string; studio_id: string; tipo_clase_id: string; inicio: string; aforo_maximo: number }>('descubrir', 'sesiones', (de, a) =>
      db.from('sesiones').select('id, studio_id, tipo_clase_id, inicio, aforo_maximo').in('studio_id', ids)
        .not('cancelada', 'is', true).gt('inicio', ahora.toISOString()).lt('inicio', hasta.toISOString())
        .order('id').range(de, a)),
  ]);
  if (tipos.error || sesiones.error) throw new Error(`descubrir: horarios: ${(tipos.error ?? sesiones.error)!.message}`);

  // Las plazas ocupadas, solo para contar: ni un dato de quién.
  const reservas = await Promise.all(trocear(sesiones.data.map((s) => s.id), 150).map((trozo) =>
    fetchAllRows<{ sesion_id: string }>('descubrir', 'reservas', (de, a) =>
      db.from('reservas').select('sesion_id').in('sesion_id', trozo).in('estado', ['CONFIRMADA', 'ASISTIDA']).order('id').range(de, a))));
  const mal = reservas.find((r) => r.error)?.error;
  // Un aforo a medias no se sirve como si fuera el bueno.
  if (mal) throw new Error(`descubrir: plazas: ${mal.message}`);
  const ocupadas = new Map<string, number>();
  for (const r of reservas.flatMap((x) => x.data)) ocupadas.set(r.sesion_id, (ocupadas.get(r.sesion_id) ?? 0) + 1);

  const sesionesPor = new Map<string, typeof sesiones.data>();
  for (const s of sesiones.data) sesionesPor.set(s.studio_id, [...(sesionesPor.get(s.studio_id) ?? []), s]);
  const tipoPor = new Map(tipos.data.map((t) => [t.id, t]));

  return Promise.all(estudios.map(async (e) => {
    const suyas = (sesionesPor.get(e.id) ?? []).sort((a, b) => a.inicio.localeCompare(b.inicio));
    const apartadas = apartadasPorSesion(await aforoApartadasDe(db as never, e.id, suyas.map((s) => s.id)));
    const clases: ClaseProxima[] = [];
    for (const s of suyas) {
      const libres = plazasLibresParaReservar(s.aforo_maximo, ocupadas.get(s.id) ?? 0, apartadas.get(s.id) ?? 0);
      if (libres <= 0) continue;
      const nombre = tipoPor.get(s.tipo_clase_id)?.nombre ?? 'Clase';
      clases.push({ id: s.id, inicio: s.inicio, nombre, disciplina: disciplinaDe(nombre), libres });
      if (clases.length >= TOPE_CLASES) break;
    }
    const susTipos = tipos.data.filter((t) => t.studio_id === e.id);
    return {
      slug: e.slug,
      nombre: e.nombre ?? e.slug,
      ...lugarDe(e.codigo_postal, e.ciudad),
      ...await marcaDe(e),
      direccion: e.direccion,
      lat: e.lat,
      lng: e.lng,
      recomendado: planDePagoActivo(e.subscription_status),
      foto: fotoPropia(e.imagen_bienvenida_url, ...susTipos.map((t) => t.foto_url)),
      disciplinas: [...new Set(susTipos.map((t) => disciplinaDe(t.nombre)).filter((d): d is Disciplina => d !== null))],
      clases,
    };
  }));
}

export async function fichaDeEstudio(
  slug: string,
  ahora = new Date(),
  /** La web pública sigue enseñando la ficha de un estudio en pausa por abandono, con su aviso; el buscador y la app no. */
  opciones: { conPausa?: boolean } = {},
): Promise<FichaEstudio | null> {
  const [e] = await estudiosPublicos(slug, ahora, opciones.conPausa === true);
  if (!e) return null;
  const enPausa = opciones.conPausa === true && (await estudiosEnPausa(admin(), e.id)).has(e.id);
  // El mismo catálogo y las mismas cuentas de plazas que su página de reservas.
  const datos = await fetchPublicStudioData(slug, undefined, { liviano: true });
  if (!datos || !('sesiones' in datos)) return null;
  const hasta = ahora.getTime() + DIAS_FICHA * 86_400_000;
  const slots = construirSlots({
    sesiones: datos.sesiones.filter((s) => new Date(s.inicio).getTime() < hasta),
    tiposClase: datos.tiposClase,
    salas: datos.salas,
    instructores: datos.instructores,
    reservas: datos.aforoReservas.map((r) => ({ id: r.id, sesionId: r.sesion_id, estado: r.estado, spotId: r.spot_id }) as Reserva),
    apartadas: apartadasPorSesion(datos.aforoApartadas),
    spots: datos.spots,
    sustitucionesConfirmadas: datos.sustitucionesConfirmadas,
    suscripciones: [],
    planesTarifa: datos.planesTarifa,
    socia: null,
    nowMs: ahora.getTime(),
    apertura: { dias: datos.studio.reservaAntelacionMaximaDias ?? null, hora: datos.studio.reservaAntelacionHora ?? null },
  });
  return {
    novedades: await novedadesDe([e.id], 5),
    tarifas: tarifasPublicas(datos.planesTarifa),
    estudio: {
      slug: e.slug,
      nombre: e.nombre ?? e.slug,
      direccion: e.direccion,
      descripcion: e.descripcion?.trim() || null,
      ciudad: lugarDe(e.codigo_postal, e.ciudad).ciudad,
      ...await marcaDe(e),
      seguidores: await seguidoresDe(e.id),
      foto: fotoPropia(e.imagen_bienvenida_url, ...datos.tiposClase.map((t) => t.fotoUrl)),
      recomendado: planDePagoActivo(e.subscription_status),
      ...(enPausa ? { enPausa: true } : {}),
    },
    clases: slots.sort((a, b) => a.inicio.localeCompare(b.inicio)).map((s) => ({
      id: s.id,
      inicio: s.inicio,
      fin: s.fin,
      nombre: s.claseNombre,
      foto: s.claseFotoUrl ?? null,
      nivel: s.nivel ?? null,
      descripcion: s.descripcion ?? null,
      instructora: s.instructorNombre ?? null,
      instructoraFoto: s.instructorFotoUrl ?? null,
      sala: s.salaNombre ?? null,
      aforo: s.aforoMaximo,
      // `ocupadas` ya trae las apartadas para ClassPass (construirSlots).
      libres: plazasLibresParaReservar(s.aforoMaximo, s.ocupadas),
      precio: s.precio ?? null,
      abreEl: s.abreEl ?? null,
    })),
  };
}
