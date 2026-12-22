import { NextResponse, type NextRequest } from 'next/server';
import { edicionPorSlug } from '@/lib/editions/registro';
import { aprobadasDe, estadoEdicion, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';
import { claveConfigurada, vistaPreviaValida, COOKIE_VISTA_PREVIA, VARIABLE_CLAVE_VISTA_PREVIA } from '@/lib/editions/vista-previa';

// El estado de una edición para la franja de la vista previa («pendiente de tu aprobación», «programada»). Solo
// responde a quien tiene la vista previa: para el resto es un 404 y no dice nada de lo que viene.

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const ahora = Date.now();
  const valida = await vistaPreviaValida(req.cookies.get(COOKIE_VISTA_PREVIA)?.value, claveConfigurada(process.env[VARIABLE_CLAVE_VISTA_PREVIA]), ahora);
  const edicion = edicionPorSlug(req.nextUrl.searchParams.get('edicion') ?? '');
  if (!valida || !edicion) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.json(
    { estado: estadoEdicion(edicion, ahora, aprobadasDe(process.env[VARIABLE_APROBADAS])), lanzamiento: edicion.lanzamiento },
    { headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } },
  );
}
