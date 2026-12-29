import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { rechazoDeVenta } from '@/lib/billing/venta-tarifa';

// ¿Está abierta la venta de este bono? SOLO LECTURA: una pregunta a la base, con la regla que también mira el cobro. La app la
// hace al elegir un bono combinado, cuya venta se puede cerrar con la tienda ya abierta. Un «no» basta para quitarlo; un «sí» no
// promete nada: el cobro lo vuelve a preguntar y además mira que el plan siga activo. Sin sesión, porque es lo mismo que enseña la tienda pública.
export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'venta-plan', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId');
  const planId = req.nextUrl.searchParams.get('planId');
  if (!studioId || !planId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const admin = getSupabaseAdmin();
  const rechazo = admin ? await rechazoDeVenta(admin, studioId, planId) : { status: 503 as const };
  // No poder comprobarlo no es un «ya no se vende»: la app se queda como estaba y decide el cobro.
  if (rechazo?.status === 503) return NextResponse.json({ error: 'No se ha podido comprobar' }, { status: 503 });
  return NextResponse.json({ aLaVenta: !rechazo }, { headers: { 'Cache-Control': 'no-store' } });
}
