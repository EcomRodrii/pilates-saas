import { NextResponse, type NextRequest } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeVerFinanzas } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { estadoCobroCuenta, stripeNiegaElAcceso } from '@/lib/billing/cuenta-puede-cobrar';
import { bloqueoPorModoPrueba } from '@/lib/payments/modo-prueba';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { stripeServidor, TIMEOUT_STRIPE_MS } from '@/lib/opening/servidor';
import type { CobroDelEstudio } from '@/lib/cobros/reintento-automatico';

export const dynamic = 'force-dynamic';

/**
 * ¿Puede el cobro diario cobrar hoy en este estudio? Mira lo mismo que mira él antes de cada recibo
 * (`cobrarReciboOffSession`): el modo de prueba y si Stripe deja cobrar a la cuenta. Sin esto, Cobros prometía «Se
 * reintenta sola mañana» con la cuenta parada. Solo lee, y solo devuelve esa palabra: ni ids ni lo que pide Stripe.
 */
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeVerFinanzas(sesion.rol)) return NextResponse.json({ error: 'Tu rol no puede ver los cobros' }, { status: 403 });
  const limitado = await enforceRateLimit(req, 'cobro-automatico', { max: 20, windowSeconds: 60 });
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });
  const responder = (estado: CobroDelEstudio) => NextResponse.json({ estado }, { headers: { 'Cache-Control': 'private, no-store' } });

  const { data: studio, error } = await admin.from('studios').select('stripe_account_id').eq('id', sesion.studioId).maybeSingle();
  if (error) return NextResponse.json({ error: 'No se pudo leer la cuenta del estudio' }, { status: 503 });
  if (await bloqueoPorModoPrueba(admin, sesion.studioId)) {
    // También bloquea si no ha podido leer el modo, y eso no es estar en prueba.
    const { data } = await admin.from('studios').select('pagos_modo_prueba').eq('id', sesion.studioId).maybeSingle();
    return responder(data?.pagos_modo_prueba ? 'EN_PRUEBA' : 'SIN_RESPUESTA');
  }
  const cuenta = studio?.stripe_account_id as string | null | undefined;
  const stripe = stripeServidor();
  if (!cuenta || !stripe || !comprobarModoStripe().puedeCobrar) return responder('SIN_RESPUESTA');
  let sinAcceso = false;
  const estado = await estadoCobroCuenta(stripe, cuenta, { timeoutMs: TIMEOUT_STRIPE_MS, siFalla: e => { sinAcceso = stripeNiegaElAcceso(e); } });
  return responder(sinAcceso ? 'SIN_ACCESO' : estado);
}
