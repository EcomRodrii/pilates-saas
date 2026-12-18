import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';

// Lo MÍNIMO que una pantalla pública necesita saber para pedir la declaración de edad y qué datos pedir: dos sí/no.
// No devuelve ningún otro ajuste del estudio (salud, IA, evidencia SEPA) ni datos de nadie.
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-politica-alta', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId') ?? '';
  if (!RE_UUID.test(studioId)) {
    return conCorsWidget(req, NextResponse.json({ error: 'Estudio no válido' }, { status: 400 }));
  }
  const p = await leerPoliticaEstudio(studioId);
  return conCorsWidget(req, NextResponse.json({ exigeMayorDeEdad: p.bloquearMenores === true, altaMinima: p.altaMinima === true }, {
    headers: { 'Cache-Control': 'no-store' },
  }));
}
