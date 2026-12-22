// Lectura y escritura de las clases online desde el panel, con la sesión de quien lo usa (la RLS decide:
// propietaria y gerencia). Una escritura que la RLS deja en cero filas NO da error: se cuentan las filas.
import { supabase } from '@/lib/db/supabase';
import { uid } from '@/lib/utils';
import { idDeYouTube, leerEnlaceDirecto } from './enlaces.ts';
import type { AccesoColeccion } from './acceso.ts';
import type { RowOndemandColecciones, RowVideosOnDemand } from '@/lib/db-types';

export type Coleccion = Omit<RowOndemandColecciones, 'tipo' | 'acceso'> & { tipo: 'COLECCION' | 'PROGRAMA'; acceso: AccesoColeccion };
export type Video = RowVideosOnDemand;
export type Resultado<T = void> = { ok: true; datos: T } | { ok: false; error: string };

const NO_GUARDADO = 'No se ha guardado. Prueba otra vez; si sigue, avisa a soporte.';
const SIN_PERMISO = 'No se ha guardado: tu usuario no puede cambiar las clases online.';

export async function cargarClasesOnline(studioId: string): Promise<Resultado<{ colecciones: Coleccion[]; videos: Video[]; activo: boolean }>> {
  const [c, v, e] = await Promise.all([
    supabase.from('ondemand_colecciones').select('*').eq('studio_id', studioId).order('orden').order('creado_en'),
    supabase.from('videos_on_demand').select('*').eq('studio_id', studioId).not('youtube_id', 'is', null).order('orden').order('creado_en'),
    supabase.from('studios').select('ondemand_activo').eq('id', studioId).maybeSingle(),
  ]);
  if (c.error || v.error || e.error) return { ok: false, error: 'No se han podido cargar las clases online.' };
  return { ok: true, datos: { colecciones: c.data as Coleccion[], videos: v.data as Video[], activo: e.data?.ondemand_activo === true } };
}

export async function cargarAutorizadas(coleccionId: string): Promise<string[]> {
  const { data } = await supabase.from('ondemand_autorizadas').select('socio_id').eq('coleccion_id', coleccionId);
  return (data ?? []).map((f) => f.socio_id as string);
}

export interface BorradorColeccion {
  id?: string;
  tipo: 'COLECCION' | 'PROGRAMA';
  titulo: string;
  descripcion: string;
  acceso: AccesoColeccion;
  planIds: string[];
}

/** Crea o actualiza; devuelve el id. Las personas autorizadas se reescriben enteras (solo si el acceso es «personas»). */
export async function guardarColeccion(studioId: string, b: BorradorColeccion, personas: string[], orden: number): Promise<Resultado<string>> {
  const titulo = b.titulo.trim();
  if (!titulo) return { ok: false, error: 'Ponle un nombre.' };
  if (b.acceso === 'PLANES' && b.planIds.length === 0) return { ok: false, error: 'Elige al menos un plan o bono.' };
  const campos = {
    tipo: b.tipo, titulo, descripcion: b.descripcion.trim() || null, acceso: b.acceso,
    plan_ids: b.acceso === 'PLANES' ? b.planIds : [],
  };
  let id = b.id;
  if (id) {
    const { data, error } = await supabase.from('ondemand_colecciones').update(campos).eq('id', id).eq('studio_id', studioId).select('id');
    if (error) return { ok: false, error: NO_GUARDADO };
    if (!data?.length) return { ok: false, error: SIN_PERMISO };
  } else {
    const { data, error } = await supabase.from('ondemand_colecciones').insert({ ...campos, studio_id: studioId, orden }).select('id');
    if (error) return { ok: false, error: NO_GUARDADO };
    if (!data?.length) return { ok: false, error: SIN_PERMISO };
    id = data[0].id as string;
  }
  const borrar = await supabase.from('ondemand_autorizadas').delete().eq('coleccion_id', id).eq('studio_id', studioId);
  if (borrar.error) return { ok: false, error: NO_GUARDADO };
  if (b.acceso === 'PERSONAS' && personas.length > 0) {
    const { error } = await supabase.from('ondemand_autorizadas')
      .insert(personas.map((socio_id) => ({ coleccion_id: id, studio_id: studioId, socio_id })));
    if (error) return { ok: false, error: NO_GUARDADO };
  }
  return { ok: true, datos: id };
}

async function cambiar(tabla: 'ondemand_colecciones' | 'videos_on_demand', id: string, studioId: string, campos: Record<string, unknown>): Promise<Resultado> {
  const { data, error } = await supabase.from(tabla).update(campos).eq('id', id).eq('studio_id', studioId).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

export const publicarColeccion = (studioId: string, id: string, publicada: boolean) => cambiar('ondemand_colecciones', id, studioId, { publicada });

export async function borrarColeccion(studioId: string, id: string): Promise<Resultado> {
  // Sus vídeos no se borran: quedan sin colección (y sin verse) por la clave foránea.
  const { data, error } = await supabase.from('ondemand_colecciones').delete().eq('id', id).eq('studio_id', studioId).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

export async function borrarVideo(studioId: string, id: string): Promise<Resultado> {
  const { data, error } = await supabase.from('videos_on_demand').delete().eq('id', id).eq('studio_id', studioId).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

export interface BorradorVideo {
  id?: string;
  coleccionId: string;
  publicado: boolean;
  enlace: string;
  titulo: string;
  descripcion: string;
  duracionMinutos: string;
  nivel: string;
  material: string;
  zonas: string[];
}

export async function guardarVideo(studioId: string, b: BorradorVideo, orden: number): Promise<Resultado<string>> {
  const youtubeId = idDeYouTube(b.enlace);
  if (!youtubeId) return { ok: false, error: 'Ese enlace no parece de YouTube. Vale el de «Compartir» o el de la barra de direcciones.' };
  const titulo = b.titulo.trim();
  if (!titulo) return { ok: false, error: 'Ponle un título.' };
  if (!b.coleccionId) return { ok: false, error: 'Elige en qué programa o colección va.' };
  const duracion = b.duracionMinutos.trim() === '' ? null : Number(b.duracionMinutos);
  if (duracion !== null && (!Number.isInteger(duracion) || duracion < 1 || duracion > 600)) return { ok: false, error: 'La duración son minutos, entre 1 y 600.' };
  const campos = {
    coleccion_id: b.coleccionId, youtube_id: youtubeId, titulo, descripcion: b.descripcion.trim() || null,
    duracion_minutos: duracion, nivel: b.nivel, material: b.material || null, zonas: b.zonas, activo: b.publicado,
  };
  if (b.id) {
    const r = await cambiar('videos_on_demand', b.id, studioId, campos);
    return r.ok ? { ok: true, datos: b.id } : r;
  }
  const { data, error } = await supabase.from('videos_on_demand')
    .insert({ ...campos, id: uid(), studio_id: studioId, orden, categoria: 'GENERAL' }).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  if (!data?.length) return { ok: false, error: SIN_PERMISO };
  return { ok: true, datos: data[0].id as string };
}

/** Intercambia el orden de dos vídeos vecinos. */
export async function moverVideo(studioId: string, a: Video, b: Video): Promise<Resultado> {
  const r1 = await cambiar('videos_on_demand', a.id, studioId, { orden: b.orden });
  if (!r1.ok) return r1;
  return cambiar('videos_on_demand', b.id, studioId, { orden: a.orden });
}

export async function activarOnDemand(studioId: string, activo: boolean): Promise<Resultado> {
  const { data, error } = await supabase.from('studios').update({ ondemand_activo: activo }).eq('id', studioId).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

// ── Clases en directo: el enlace de una clase del calendario ───────────────────────────────────────────────────────
export interface ClaseConDirecto { id: string; titulo: string; inicio: string; url: string | null }

export async function cargarDirectos(studioId: string): Promise<Resultado<{ clases: ClaseConDirecto[]; minutosAntes: number }>> {
  const desde = new Date().toISOString();
  const hasta = new Date(Date.now() + 21 * 86_400_000).toISOString();
  const [ses, dir, est] = await Promise.all([
    supabase.from('sesiones').select('id, inicio, tipo_clase_id').eq('studio_id', studioId).eq('cancelada', false).gte('inicio', desde).lte('inicio', hasta).order('inicio').limit(80),
    supabase.from('ondemand_directos').select('sesion_id, url').eq('studio_id', studioId),
    supabase.from('studios').select('directo_minutos_antes').eq('id', studioId).maybeSingle(),
  ]);
  if (ses.error || dir.error || est.error) return { ok: false, error: 'No se han podido leer las clases del calendario.' };
  const tiposIds = [...new Set((ses.data ?? []).map((x) => x.tipo_clase_id).filter((x): x is string => !!x))];
  const tipos = tiposIds.length ? await supabase.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).in('id', tiposIds) : { data: [], error: null };
  if (tipos.error) return { ok: false, error: 'No se han podido leer las clases del calendario.' };
  const nombre = new Map((tipos.data ?? []).map((t) => [t.id as string, t.nombre as string]));
  const url = new Map((dir.data ?? []).map((d) => [d.sesion_id as string, d.url as string]));
  return {
    ok: true,
    datos: {
      clases: (ses.data ?? []).map((x) => ({ id: x.id as string, titulo: nombre.get(x.tipo_clase_id as string) ?? 'Clase', inicio: x.inicio as string, url: url.get(x.id as string) ?? null })),
      minutosAntes: typeof est.data?.directo_minutos_antes === 'number' ? est.data.directo_minutos_antes : 10,
    },
  };
}

/** Pone o cambia el enlace de una clase. Solo YouTube, Google Meet o Zoom: cualquier otro enlace se rechaza. */
export async function guardarDirecto(studioId: string, sesionId: string, texto: string): Promise<Resultado> {
  const enlace = leerEnlaceDirecto(texto);
  if (!enlace) return { ok: false, error: 'Pega un enlace de YouTube, Google Meet o Zoom.' };
  const { data, error } = await supabase.from('ondemand_directos').upsert({ sesion_id: sesionId, studio_id: studioId, url: enlace.url }, { onConflict: 'sesion_id' }).select('sesion_id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

export async function quitarDirecto(studioId: string, sesionId: string): Promise<Resultado> {
  const { data, error } = await supabase.from('ondemand_directos').delete().eq('sesion_id', sesionId).eq('studio_id', studioId).select('sesion_id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}

export async function cambiarMinutosAntes(studioId: string, minutos: number): Promise<Resultado> {
  if (!Number.isInteger(minutos) || minutos < 0 || minutos > 120) return { ok: false, error: 'Entre 0 y 120 minutos.' };
  const { data, error } = await supabase.from('studios').update({ directo_minutos_antes: minutos }).eq('id', studioId).select('id');
  if (error) return { ok: false, error: NO_GUARDADO };
  return data?.length ? { ok: true, datos: undefined } : { ok: false, error: SIN_PERMISO };
}
