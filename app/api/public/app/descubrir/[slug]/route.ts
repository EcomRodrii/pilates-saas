import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { fichaDeEstudio } from '@/lib/descubrir/servidor';

export const dynamic = 'force-dynamic';

// GET /api/public/app/descubrir/<slug> — la ficha de un estudio con sus clases de 14 días.
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const limitado = await enforceRateLimit(req, 'app-descubrir-estudio', { max: 90, windowSeconds: 600 });
  if (limitado) return limitado;
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return NextResponse.json({ error: 'no encontrado' }, { status: 404 });
  try {
    const ficha = await fichaDeEstudio(slug);
    if (!ficha) return NextResponse.json({ error: 'no encontrado' }, { status: 404 });
    return NextResponse.json(ficha, { headers: { 'Cache-Control': 'public, s-maxage=20, stale-while-revalidate=40' } });
  } catch (err) {
    return errorInterno('public/app/descubrir/[slug]:GET', err, 'No se ha podido cargar este estudio. Inténtalo de nuevo.');
  }
}
