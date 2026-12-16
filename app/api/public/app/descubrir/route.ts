import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { listarEstudios } from '@/lib/descubrir/servidor';

export const dynamic = 'force-dynamic';

// GET /api/public/app/descubrir — los estudios y sus próximas clases con plaza, para quien
// abre la app Tentare sin tener estudio (decisión del fundador,
// 8-dic-2026: salen los que tienen dirección, equipo y clases).
// Cacheado en el CDN un minuto: la plaza la decide la reserva, no esta lista.
export async function GET(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'app-descubrir', { max: 60, windowSeconds: 600 });
  if (limitado) return limitado;
  try {
    return NextResponse.json({ estudios: await listarEstudios() }, {
      headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' },
    });
  } catch (err) {
    return errorInterno('public/app/descubrir:GET', err, 'No se han podido cargar los estudios. Inténtalo de nuevo.');
  }
}
