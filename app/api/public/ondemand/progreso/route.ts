import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { resolverStudioPorSlug, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { leerCatalogoDeAlumna } from '@/lib/ondemand/servidor';
import { sumarVisionado } from '@/lib/ondemand/informes';
import { hoyEnEstudio } from '@/lib/utils';

// Guarda por dónde va una alumna en un vídeo (segundos, visto, favorito). Solo de un vídeo que ELLA puede ver: se
// comprueba con el mismo catálogo que se le reparte, así que un id ajeno o de una colección que no le toca contesta
// como uno que no existe. No gasta nada de su plan: ver vídeos es ilimitado mientras cumpla las condiciones.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-ondemand-progreso', { max: 120, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { slug?: unknown; videoId?: unknown; segundos?: unknown; visto?: unknown; favorito?: unknown } | null;
  const slug = typeof body?.slug === 'string' ? body.slug.trim() : '';
  const videoId = typeof body?.videoId === 'string' ? body.videoId : '';
  if (!slug || !videoId) return errorPeticion('Faltan datos.');
  const segundos = typeof body?.segundos === 'number' && Number.isFinite(body.segundos) ? Math.min(86_400, Math.max(0, Math.round(body.segundos))) : undefined;
  const visto = typeof body?.visto === 'boolean' ? body.visto : undefined;
  const favorito = typeof body?.favorito === 'boolean' ? body.favorito : undefined;
  if (segundos === undefined && visto === undefined && favorito === undefined) return errorPeticion('No hay nada que guardar.');

  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const estudio = await resolverStudioPorSlug(admin as never, slug);
  if (!estudio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });
  const studioId = String(estudio.row.id);
  const socioId = await socioAutenticado(user.userId, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (estudio.row.ondemand_activo !== true) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  try {
    const catalogo = await leerCatalogoDeAlumna(admin, { studioId, socioId, minutosAntes: 0 });
    if (!catalogo) return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 503 });
    const suyo = catalogo.colecciones.some((c) => c.videos.some((v) => v.id === videoId));
    if (!suyo) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    // Lo visto de verdad desde el último guardado, para los informes del estudio. Si no se puede leer, se guarda la
    // posición igual y esos segundos no se cuentan.
    let contado: { vistas_por_dia?: Record<string, number> } = {};
    if (segundos !== undefined) {
      const previo = await admin.from('ondemand_progreso').select('segundos, vistas_por_dia').eq('socio_id', socioId).eq('video_id', videoId).maybeSingle();
      if (!previo.error) {
        const p = previo.data as { segundos: number; vistas_por_dia: Record<string, number> | null } | null;
        contado = { vistas_por_dia: sumarVisionado(p?.vistas_por_dia, p?.segundos ?? 0, segundos, hoyEnEstudio()) };
      }
    }

    const { error } = await admin.from('ondemand_progreso').upsert({
      socio_id: socioId, video_id: videoId, studio_id: studioId, ...contado,
      ...(segundos !== undefined ? { segundos } : {}), ...(visto !== undefined ? { visto } : {}), ...(favorito !== undefined ? { favorito } : {}),
      actualizado_en: new Date().toISOString(),
    }, { onConflict: 'socio_id,video_id' });
    if (error) return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorInterno('public/ondemand/progreso:POST', err, 'No se ha podido guardar.');
  }
}
