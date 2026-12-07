import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { marcaDelEstudio } from '@/lib/app-nativa/icono-estudio';
import { familiaDeClase, imagenDeClase, imagenDeEstudio } from '@/lib/imagenes-por-defecto';
import { entradaNuevaActiva, listables, type ClaseProxima, type Disciplina } from '@/lib/app-nativa/explorar';

export const dynamic = 'force-dynamic';

// GET /api/public/app/explorar — los estudios que quieren salir en el buscador de la app (`visible_en_network`, su
// interruptor) y tienen la página abierta. Solo lo que ya es público en su ficha: nombre, ciudad, descripción, foto, icono y
// color. Con el interruptor de despliegue apagado no existe. Tope por IP, como «Busca tu estudio».
export async function GET(req: NextRequest) {
  if (!entradaNuevaActiva()) return NextResponse.json({ error: 'No disponible' }, { status: 404 });
  const limitado = await enforceRateLimit(req, 'app-explorar-estudios', { max: 30, windowSeconds: 600 });
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'sin service-role' }, { status: 500 });

  try {
    const { data, error } = await admin.from('studios')
      .select('id, slug, nombre, ciudad, descripcion, logo_url, color_primario, imagen_bienvenida_url, pagina_publica_oculta')
      .eq('visible_en_network', true)
      .order('nombre', { ascending: true })
      .limit(60);
    if (error) throw error;
    const lista = listables(data ?? []);
    // Las próximas clases de la semana y los tipos que da cada uno: lo mismo que ya se ve en su página de reservas.
    const idsEstudios = lista.map((s) => s.id as string);
    const proximas = new Map<string, ClaseProxima[]>();
    const disciplinas = new Map<string, Set<Disciplina>>();
    if (idsEstudios.length) {
      const ahora = new Date();
      const [{ data: tipos, error: eTipos }, { data: ses, error: eSes }] = await Promise.all([
        admin.from('tipos_clase').select('id, studio_id, nombre, foto_url').in('studio_id', idsEstudios),
        admin.from('sesiones').select('studio_id, inicio, tipo_clase_id, cancelada').in('studio_id', idsEstudios)
          .gt('inicio', ahora.toISOString()).lt('inicio', new Date(ahora.getTime() + 7 * 86_400_000).toISOString())
          .order('inicio', { ascending: true }).limit(500),
      ]);
      if (eTipos) throw eTipos;
      if (eSes) throw eSes;
      const porTipo = new Map((tipos ?? []).map((t) => [t.id as string, t]));
      for (const x of ses ?? []) {
        if (x.cancelada) continue;
        const sid = x.studio_id as string;
        const t = porTipo.get(x.tipo_clase_id as string);
        const nombreClase = (t?.nombre as string | undefined) ?? 'Clase';
        const familia = (familiaDeClase(nombreClase) as string) === 'generica' ? null : familiaDeClase(nombreClase) as Disciplina;
        if (familia) disciplinas.set(sid, (disciplinas.get(sid) ?? new Set()).add(familia));
        const l = proximas.get(sid) ?? [];
        if (l.length < 4) {
          l.push({ nombre: nombreClase, inicio: x.inicio as string, disciplina: familia, foto: imagenDeClase({ fotoUrl: t?.foto_url as string | null, nombre: nombreClase }) });
          proximas.set(sid, l);
        }
      }
    }
    const estudios = await Promise.all(lista.map(async (s) => {
      const nombre = (s.nombre as string | null)?.trim() || s.slug;
      return {
        slug: s.slug,
        nombre,
        ciudad: (s.ciudad as string | null)?.trim() || null,
        descripcion: (s.descripcion as string | null)?.trim().slice(0, 140) || null,
        foto: imagenDeEstudio('portada', s.imagen_bienvenida_url as string | null, s.slug),
        proximas: proximas.get(s.id as string) ?? [],
        disciplinas: [...(disciplinas.get(s.id as string) ?? [])],
        ...await marcaDelEstudio({ id: s.id as string, nombre, logo_url: s.logo_url as string | null, color_primario: s.color_primario as string | null }),
      };
    }));
    return NextResponse.json({ estudios }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('public/app/explorar:GET', err, 'No se han podido cargar los estudios.');
  }
}
