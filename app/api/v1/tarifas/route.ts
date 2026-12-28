import { NextRequest } from 'next/server';
import { conApiPublica, error } from '@/lib/api-publica/servidor';
import { COLUMNAS, tarifaPublica } from '@/lib/api-publica/serializar';
import { conVentaCerrada } from '@/lib/planes/venta-cerrada';

// GET /api/v1/tarifas — `planes:leer`. El catálogo de planes y bonos del
// estudio, con su precio en céntimos. Es corto (decenas de filas): sin
// paginación. `?activas=true` deja solo las que se venden hoy: un bono combinado
// con la venta cerrada sale con `activa: false`.
export async function GET(req: NextRequest) {
  return conApiPublica(req, { scope: 'planes:leer', ruta: '/api/v1/tarifas' }, async (ctx, admin) => {
    const activas = req.nextUrl.searchParams.get('activas') === 'true';
    let q = admin.from('planes_tarifa').select(`${COLUMNAS.tarifa}, reparto_sesiones`).eq('studio_id', ctx.studioId);
    if (activas) q = q.eq('activo', true);
    const [{ data, error: errorBd }, { data: estudio, error: errorEstudio }] = await Promise.all([
      q.order('nombre', { ascending: true }).limit(500),
      admin.from('studios').select('bonos_combinados_venta_abierta').eq('id', ctx.studioId).maybeSingle(),
    ]);
    if (errorBd || errorEstudio) return error(500, 'server_error', 'No se pudo leer el catálogo.', ctx.requestId);
    const tarifas = conVentaCerrada((data ?? []) as unknown as Record<string, unknown>[], estudio?.bonos_combinados_venta_abierta);
    return { status: 200, body: tarifas.filter((f) => !activas || f.activo === true).map(tarifaPublica) };
  });
}
