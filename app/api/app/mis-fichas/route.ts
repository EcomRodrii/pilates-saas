import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// GET /api/app/mis-fichas — para «Información personal» de la app Tentare: sus
// apellidos y su foto en cada estudio donde es alumna. Solo lee; se escribe por
// las rutas de siempre (`/api/public/socio` y `/api/public/foto-perfil`).
// Solo fichas YA vinculadas a la cuenta del JWT: ni ids del cliente ni fichas
// que coincidan por email.
export async function GET(req: NextRequest) {
  const limitada = await enforceRateLimit(req, 'app-mis-fichas', { max: 30, windowSeconds: 60 });
  if (limitada) return limitada;

  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const suyas = await admin.from('socios').select('id, studio_id, apellidos, foto_url')
      .eq('auth_user_id', user.userId).is('borrado_en', null);
    if (suyas.error) throw suyas.error;
    const filas = suyas.data ?? [];
    const estudios = filas.length === 0 ? { data: [], error: null }
      : await admin.from('studios').select('id, slug, nombre').in('id', filas.map((f) => f.studio_id as string));
    if (estudios.error) throw estudios.error;
    const porId = new Map((estudios.data ?? []).map((e) => [e.id as string, e]));

    const fichas = await Promise.all(filas.filter((f) => porId.get(f.studio_id as string)?.slug).map(async (f) => {
      const e = porId.get(f.studio_id as string)!;
      // El objeto en el bucket privado es el id de la socia. Sin firma, iniciales.
      const firmada = f.foto_url
        ? (await admin.storage.from('avatars-privadas').createSignedUrl(f.id as string, 3600)).data?.signedUrl ?? null
        : null;
      return {
        studioId: f.studio_id as string, slug: e.slug as string, estudio: e.nombre as string,
        apellidos: (f.apellidos as string | null) ?? '', foto: firmada,
      };
    }));
    return NextResponse.json({ fichas }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorInterno('app/mis-fichas:GET', err, 'No hemos podido cargar tu foto y tus apellidos.');
  }
}
