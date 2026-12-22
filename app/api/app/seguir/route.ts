import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { estudioVisible, seguidoresDe } from '@/lib/descubrir/servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';

const SIN_CACHE = { 'Cache-Control': 'no-store' };

// Seguir un estudio desde la app: solo trae sus novedades públicas. No crea ficha, no le da ningún
// dato al estudio, y la cuenta sale del token, nunca de la petición.
//   GET [?slug=]   → los slugs que sigue (y cuántos siguen a ese)
//   PUT    {slug}  → seguir
//   DELETE {slug}  → dejar de seguir
// La cifra de seguidores es pública; quiénes son, nunca.
async function quien(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'app-seguir', { max: 60, windowSeconds: 60 });
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  return { admin, userId: user.userId };
}

/** La cifra de un estudio que puede salir en la app; de los demás no se dice. */
const cifraDe = async (slug: string) => {
  const id = slug ? await estudioVisible(slug) : null;
  return id ? seguidoresDe(id) : null;
};

const slugDe = async (req: NextRequest) => {
  const slug = ((await req.json().catch(() => null)) as { slug?: unknown } | null)?.slug;
  return typeof slug === 'string' && slug.length <= 120 ? slug : '';
};

export async function GET(req: NextRequest) {
  const q = await quien(req);
  if (q instanceof Response) return q;
  try {
    const { data, error } = await q.admin.from('estudios_seguidos').select('studios(slug)').eq('auth_user_id', q.userId).limit(200);
    if (error) throw error;
    const slugs = (data as unknown as { studios: { slug: string | null } | null }[]).map((f) => f.studios?.slug).filter(Boolean);
    const seguidores = await cifraDe(req.nextUrl.searchParams.get('slug')?.slice(0, 120) ?? '');
    return NextResponse.json({ slugs, seguidores }, { headers: SIN_CACHE });
  } catch (err) {
    return errorInterno('app/seguir:GET', err, 'No se ha podido comprobar a quién sigues.');
  }
}

export async function PUT(req: NextRequest) {
  const q = await quien(req);
  if (q instanceof Response) return q;
  try {
    const studioId = await estudioVisible(await slugDe(req) || '-');
    if (!studioId) return errorPeticion('Este estudio no está disponible en la app.');
    const { error } = await q.admin.from('estudios_seguidos')
      .upsert({ auth_user_id: q.userId, studio_id: studioId }, { onConflict: 'auth_user_id,studio_id', ignoreDuplicates: true });
    if (error) throw error;
    return NextResponse.json({ siguiendo: true, seguidores: await seguidoresDe(studioId) }, { headers: SIN_CACHE });
  } catch (err) {
    return errorInterno('app/seguir:PUT', err, 'No se ha podido seguir este estudio.');
  }
}

export async function DELETE(req: NextRequest) {
  const q = await quien(req);
  if (q instanceof Response) return q;
  try {
    // Sin el filtro de visibles: de un estudio que se ha quitado de la app también se puede salir.
    const slug = await slugDe(req);
    const estudio = await q.admin.from('studios').select('id').eq('slug', slug || '-').maybeSingle();
    if (estudio.error) throw estudio.error;
    if (estudio.data) {
      const { error } = await q.admin.from('estudios_seguidos').delete()
        .eq('auth_user_id', q.userId).eq('studio_id', estudio.data.id as string);
      if (error) throw error;
    }
    return NextResponse.json({ siguiendo: false, seguidores: await cifraDe(slug) }, { headers: SIN_CACHE });
  } catch (err) {
    return errorInterno('app/seguir:DELETE', err, 'No se ha podido dejar de seguir.');
  }
}
