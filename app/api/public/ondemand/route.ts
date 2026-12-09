import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { resolverStudioPorSlug, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { leerCatalogoDeAlumna } from '@/lib/ondemand/servidor';

// Las clases online de UNA alumna: solo lo que su plan y sus permisos le dejan ver (lo decide `lib/ondemand/acceso.ts`).
// Identidad: la del JWT verificado + `socioAutenticado` con el estudio del slug; nunca un id del cuerpo. POST y no GET
// para que el slug y la sesión no queden en la URL de los logs. Solo LECTURA.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-ondemand', { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { slug?: unknown } | null;
  const slug = typeof body?.slug === 'string' ? body.slug.trim() : '';
  if (!slug) return errorPeticion('Falta el estudio.');

  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const estudio = await resolverStudioPorSlug(admin as never, slug);
  if (!estudio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });
  const studioId = String(estudio.row.id);
  const socioId = await socioAutenticado(user.userId, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  // Apagado por el estudio: la alumna no ve ni que existe.
  if (estudio.row.ondemand_activo !== true) return NextResponse.json({ activo: false });

  try {
    const minutosAntes = typeof estudio.row.directo_minutos_antes === 'number' ? estudio.row.directo_minutos_antes : 10;
    const catalogo = await leerCatalogoDeAlumna(admin, { studioId, socioId, minutosAntes });
    if (!catalogo) return NextResponse.json({ error: 'No se han podido leer las clases.' }, { status: 503 });
    return NextResponse.json({ activo: true, ...catalogo }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorInterno('public/ondemand:POST', err, 'No se han podido leer las clases.');
  }
}
