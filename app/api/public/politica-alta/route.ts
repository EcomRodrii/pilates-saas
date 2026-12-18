import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';

// Lo MÍNIMO que una pantalla pública necesita saber para pedir la declaración de edad y qué datos pedir: dos sí/no.
// No devuelve ningún otro ajuste del estudio (salud, IA, evidencia SEPA) ni datos de nadie.
// `studios.id` es texto (`studio-…`, ver `lib/id-estudio.ts`), no un UUID: solo se acota forma y longitud.
const RE_ID_ESTUDIO = /^[A-Za-z0-9_-]{1,100}$/;

export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-politica-alta', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId') ?? '';
  if (!RE_ID_ESTUDIO.test(studioId)) {
    return conCorsWidget(req, NextResponse.json({ error: 'Estudio no válido' }, { status: 400 }));
  }
  const p = await leerPoliticaEstudio(studioId);
  return conCorsWidget(req, NextResponse.json({ exigeMayorDeEdad: p.bloquearMenores === true, altaMinima: p.altaMinima === true }, {
    headers: { 'Cache-Control': 'no-store' },
  }));
}
