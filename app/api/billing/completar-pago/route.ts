import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { olvidarPagoPendiente, pendienteTerminado, primerPagoSinConfirmar, type TablaPlan } from '@/lib/billing/pago-pendiente';

// «Completar pago»: retoma la contratación que quedó con el primer pago a medias. No crea
// ningún cobro: lleva a la factura de Stripe de esa suscripción, o la olvida si ya caducó.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'billing-completar-pago', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const key = process.env.STRIPE_SECRET_KEY;
  const admin = getSupabaseAdmin();
  if (!key || !admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede gestionar la suscripción' }, { status: 403 });
  }

  try {
    const { data: propio, error } = await admin.from('studios')
      .select('cadena_id, subscription_id, subscription_status, suscripcion_pendiente_id').eq('id', sesion.studioId).single();
    if (error) throw new Error(error.message);
    let tabla: TablaPlan = 'studios';
    let subId = propio.suscripcion_pendiente_id as string | null;
    if (!subId && propio.cadena_id) {
      const { data: cadena, error: e2 } = await admin.from('cadenas')
        .select('suscripcion_pendiente_id').eq('id', propio.cadena_id).maybeSingle();
      if (e2) throw new Error(e2.message);
      subId = (cadena?.suscripcion_pendiente_id as string | null) ?? null;
      if (subId) tabla = 'cadenas';
      else {
        // La pendiente puede ser de otra sede de la misma cadena.
        const { data: sedes, error: e3 } = await admin.from('studios')
          .select('suscripcion_pendiente_id').eq('cadena_id', propio.cadena_id).not('suscripcion_pendiente_id', 'is', null).limit(1);
        if (e3) throw new Error(e3.message);
        subId = (sedes?.[0]?.suscripcion_pendiente_id as string | null) ?? null;
      }
    }
    // Filas escritas antes de este cambio: la pendiente es la propia suscripción.
    if (!subId && propio.subscription_status === 'incomplete') subId = propio.subscription_id as string | null;
    if (!subId) return NextResponse.json({ terminado: true });

    const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
    const sub = await stripe.subscriptions.retrieve(subId, { expand: ['latest_invoice'] });
    // Ya cobrada (la marca quedó atrás) o caducada: en los dos casos no hay nada que completar.
    if (pendienteTerminado(sub.status) || !primerPagoSinConfirmar(sub)) {
      await olvidarPagoPendiente(admin, tabla, subId);
      return NextResponse.json({ terminado: true });
    }
    const factura = sub.latest_invoice;
    const url = factura && typeof factura === 'object' && factura.status === 'open' ? factura.hosted_invoice_url : null;
    if (!url) return NextResponse.json({ error: 'El pago se está procesando. Vuelve a mirar en unos minutos.' }, { status: 409 });
    return NextResponse.json({ url });
  } catch (err) {
    return errorInterno('billing/completar-pago', err, 'No se ha podido recuperar el pago. Inténtalo de nuevo.');
  }
}
