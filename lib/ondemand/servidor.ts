// Lectura de las clases online para UNA alumna, con service-role (ella no tiene políticas en estas tablas: el servidor
// reparte lo que las reglas de `acceso.ts` dejan). Cada consulta filtra por estudio y por alumna.
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '@/lib/utils';
import { armarCatalogo, type CatalogoApp, type FilaColeccion, type FilaDirecto, type FilaProgreso, type FilaVideo } from './catalogo.ts';
import type { AlumnaParaAcceso, SuscripcionParaAcceso } from './acceso.ts';

const DIAS_DIRECTOS = 14;

export async function leerCatalogoDeAlumna(admin: SupabaseClient, p: { studioId: string; socioId: string; minutosAntes: number; ahora?: Date }): Promise<CatalogoApp | null> {
  const ahora = p.ahora ?? new Date();
  const hoy = hoyEnEstudio(ahora);
  const hasta = new Date(ahora.getTime() + DIAS_DIRECTOS * 86_400_000).toISOString();

  const [col, vid, prog, aut, sus, pausa, dir] = await Promise.all([
    admin.from('ondemand_colecciones').select('id, tipo, titulo, descripcion, portada_url, orden, publicada, destacada, acceso, plan_ids').eq('studio_id', p.studioId).eq('publicada', true),
    admin.from('videos_on_demand').select('id, coleccion_id, titulo, descripcion, youtube_id, duracion_minutos, nivel, material, zonas, orden, activo').eq('studio_id', p.studioId).not('youtube_id', 'is', null).not('coleccion_id', 'is', null),
    admin.from('ondemand_progreso').select('video_id, segundos, visto, favorito').eq('studio_id', p.studioId).eq('socio_id', p.socioId).order('actualizado_en', { ascending: false }).limit(300),
    admin.from('ondemand_autorizadas').select('coleccion_id').eq('studio_id', p.studioId).eq('socio_id', p.socioId),
    admin.from('suscripciones').select('plan_id, estado, fecha_fin, sesiones_restantes').eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'ACTIVA'),
    admin.rpc('socio_en_pausa', { p_studio_id: p.studioId, p_socio_id: p.socioId, p_fecha: hoy }),
    admin.from('ondemand_directos').select('sesion_id, url').eq('studio_id', p.studioId),
  ]);
  // Si falla una lectura de la que sale «no ve nada», se dice: una alumna con plan no puede ver «vacío» por un 504.
  if (col.error || vid.error || prog.error || aut.error || sus.error || pausa.error || dir.error) return null;

  const planIds = [...new Set((sus.data ?? []).map((s) => s.plan_id).filter((x): x is string => !!x))];
  const planes = planIds.length
    ? await admin.from('planes_tarifa').select('id, tipo').eq('studio_id', p.studioId).in('id', planIds)
    : { data: [] as Array<{ id: string; tipo: string }>, error: null };
  if (planes.error) return null;
  const tipoDe = new Map((planes.data ?? []).map((x) => [x.id, x.tipo]));
  const suscripciones: SuscripcionParaAcceso[] = (sus.data ?? []).flatMap((s) => {
    const tipo = tipoDe.get(s.plan_id ?? '');
    if (!s.plan_id || (tipo !== 'MENSUAL' && tipo !== 'BONO' && tipo !== 'PUNTUAL')) return [];
    return [{ planId: s.plan_id, tipoPlan: tipo, estado: s.estado, fechaFin: s.fecha_fin, sesionesRestantes: s.sesiones_restantes }];
  });
  const alumna: AlumnaParaAcceso = { hoy, enPausa: pausa.data === true, suscripciones, autorizada: new Set((aut.data ?? []).map((a) => a.coleccion_id)) };

  const idsDirectos = (dir.data ?? []).map((d) => d.sesion_id);
  let directos: FilaDirecto[] = [];
  if (idsDirectos.length) {
    const [ses, res] = await Promise.all([
      admin.from('sesiones').select('id, inicio, fin, cancelada, tipo_clase_id').eq('studio_id', p.studioId).in('id', idsDirectos).gte('fin', ahora.toISOString()).lte('inicio', hasta),
      admin.from('reservas').select('sesion_id, estado').eq('studio_id', p.studioId).eq('socio_id', p.socioId).in('sesion_id', idsDirectos),
    ]);
    if (ses.error || res.error) return null;
    const tiposIds = [...new Set((ses.data ?? []).map((s) => s.tipo_clase_id).filter((x): x is string => !!x))];
    const tipos = tiposIds.length ? await admin.from('tipos_clase').select('id, nombre').eq('studio_id', p.studioId).in('id', tiposIds) : { data: [], error: null };
    if (tipos.error) return null;
    const nombre = new Map((tipos.data ?? []).map((t) => [t.id, t.nombre]));
    const url = new Map((dir.data ?? []).map((d) => [d.sesion_id, d.url]));
    const estadoRes = new Map((res.data ?? []).map((r) => [r.sesion_id as string, r.estado as string]));
    directos = (ses.data ?? []).map((s) => ({
      sesionId: s.id, titulo: nombre.get(s.tipo_clase_id ?? '') ?? 'Clase en directo', inicio: s.inicio, fin: s.fin,
      cancelada: s.cancelada === true, url: url.get(s.id) ?? '', estadoReserva: estadoRes.get(s.id) ?? null,
    }));
  }

  const colecciones: FilaColeccion[] = (col.data ?? []).map((c) => ({
    id: c.id, tipo: c.tipo === 'PROGRAMA' ? 'PROGRAMA' : 'COLECCION', titulo: c.titulo, descripcion: c.descripcion, portadaUrl: c.portada_url, orden: c.orden,
    publicada: c.publicada, destacada: c.destacada, acceso: (['TODAS', 'CUOTA', 'PLANES', 'PERSONAS'] as const).find((a) => a === c.acceso) ?? 'PERSONAS', planIds: c.plan_ids ?? [],
  }));
  const videos: FilaVideo[] = (vid.data ?? []).map((v) => ({
    id: v.id, coleccionId: v.coleccion_id, titulo: v.titulo, descripcion: v.descripcion, youtubeId: v.youtube_id, duracionMinutos: v.duracion_minutos,
    nivel: v.nivel, material: v.material, zonas: v.zonas ?? [], orden: v.orden ?? 0, activo: v.activo !== false,
  }));
  const progreso: FilaProgreso[] = (prog.data ?? []).map((x) => ({ videoId: x.video_id, segundos: x.segundos, visto: x.visto, favorito: x.favorito }));

  return armarCatalogo({ colecciones, videos, progreso, directos, alumna, minutosAntes: p.minutosAntes, ahora });
}
