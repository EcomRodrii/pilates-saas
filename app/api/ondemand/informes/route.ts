import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { hoyEnEstudio } from '@/lib/utils';
import { armarInforme, type FilaVista } from '@/lib/ondemand/informes';

export const dynamic = 'force-dynamic';

const PERIODOS = [7, 30, 90];

// Informes On Demand: quién ve qué. Solo propietaria y gerencia (los mismos que gestionan las clases online); con
// service_role, así que cada consulta filtra por el estudio de la sesión.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO' && sesion.rol !== 'MANAGER') return NextResponse.json({ error: 'No tienes permiso.' }, { status: 403 });
  const limited = await enforceRateLimit(req, 'ondemand-informes', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  const pedido = Number(new URL(req.url).searchParams.get('dias'));
  const periodo = PERIODOS.includes(pedido) ? pedido : 30;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const [prog, vids] = await Promise.all([
      admin.from('ondemand_progreso').select('socio_id, video_id, visto, favorito, actualizado_en, vistas_por_dia').eq('studio_id', sesion.studioId).limit(10_000),
      admin.from('videos_on_demand').select('id, titulo, youtube_id').eq('studio_id', sesion.studioId).not('youtube_id', 'is', null),
    ]);
    if (prog.error) throw prog.error;
    if (vids.error) throw vids.error;
    const filas = (prog.data ?? []) as unknown as FilaVista[];
    const ids = [...new Set(filas.map((f) => f.socio_id))];
    const nombres = new Map<string, string>();
    const planes = new Map<string, string>();
    // De 200 en 200: la lista de ids va en la URL de PostgREST.
    for (let i = 0; i < ids.length; i += 200) {
      const trozo = ids.slice(i, i + 200);
      const [socios, subs] = await Promise.all([
        admin.from('socios').select('id, nombre, apellidos').eq('studio_id', sesion.studioId).is('borrado_en', null).in('id', trozo),
        admin.from('suscripciones').select('socio_id, planes_tarifa(nombre)').eq('studio_id', sesion.studioId).eq('estado', 'ACTIVA').in('socio_id', trozo),
      ]);
      if (socios.error) throw socios.error;
      if (subs.error) throw subs.error;
      for (const s of socios.data ?? []) nombres.set(s.id as string, `${s.nombre ?? ''} ${s.apellidos ?? ''}`.trim());
      for (const s of (subs.data ?? []) as unknown as { socio_id: string; planes_tarifa: { nombre: string } | null }[]) {
        if (s.planes_tarifa) planes.set(s.socio_id, s.planes_tarifa.nombre);
      }
    }
    // Quien se dio de baja y borró sus datos no sale en el informe.
    return NextResponse.json(armarInforme({
      filas: filas.filter((f) => nombres.has(f.socio_id)), videos: (vids.data ?? []) as { id: string; titulo: string; youtube_id: string | null }[],
      nombres, planes, hoy: hoyEnEstudio(), periodo,
    }));
  } catch (err) {
    return errorInterno('ondemand/informes:GET', err, 'No se ha podido cargar el informe.');
  }
}
