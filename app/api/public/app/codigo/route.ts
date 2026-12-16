import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { fetchAllRows } from '@/lib/supabase-data';
import { codigoDeEstudio, normalizarCodigo } from '@/lib/app-nativa/codigo-estudio';
import { marcaDelEstudio } from '@/lib/app-nativa/icono-estudio';

export const dynamic = 'force-dynamic';

// GET /api/public/app/codigo?c= — de qué estudio es un código. Devuelve lo mismo que ya es
// público en /reservar/<slug>. También los que no salen en «Descubrir»: quien tiene el código
// ya sabe a cuál va. Con la página pública oculta, no.
export async function GET(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'app-codigo-estudio', { max: 20, windowSeconds: 600 });
  if (limitado) return limitado;
  const codigo = normalizarCodigo(req.nextUrl.searchParams.get('c') ?? '');
  const noEsta = () => NextResponse.json({ error: 'Ese código no es de ningún estudio.' }, { status: 404 });
  if (!codigo) return noEsta();
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'sin service-role' }, { status: 500 });

  try {
    const ids = await fetchAllRows<{ id: string }>('app-codigo', 'studios', (de, a) =>
      admin.from('studios').select('id').not('slug', 'is', null).not('pagina_publica_oculta', 'is', true).order('id').range(de, a));
    if (ids.error) throw ids.error;
    const id = ids.data.find((s) => codigoDeEstudio(s.id) === codigo)?.id;
    if (!id) return noEsta();
    const { data, error } = await admin.from('studios').select('id, slug, nombre, ciudad, logo_url, color_primario').eq('id', id).single();
    if (error) throw error;
    const slug = data.slug as string;
    const nombre = (data.nombre as string | null) ?? slug;
    return NextResponse.json({
      estudio: {
        slug, nombre, ciudad: (data.ciudad as string | null) ?? null,
        ...await marcaDelEstudio({ id, nombre, logo_url: data.logo_url as string | null, color_primario: data.color_primario as string | null }),
      },
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('public/app/codigo:GET', err, 'No se ha podido comprobar. Inténtalo de nuevo.');
  }
}
