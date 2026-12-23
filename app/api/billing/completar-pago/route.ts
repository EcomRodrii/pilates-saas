import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { conLaPrimeraFactura, decidirCompletarPago, olvidarPagoPendiente, type TablaPlan } from '@/lib/billing/pago-pendiente';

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
    let aplicadaId = propio.subscription_id as string | null;
    // Quién es titular de la fila que la tiene, si no es la sede de esta sesión.
    let titular: string | null = null;
    let ajena = false;
    if (!subId && propio.cadena_id) {
      const { data: cadena, error: e2 } = await admin.from('cadenas')
        .select('suscripcion_pendiente_id, subscription_id, owner_auth_user_id').eq('id', propio.cadena_id).maybeSingle();
      if (e2) throw new Error(e2.message);
      let fila = cadena;
      if (cadena?.suscripcion_pendiente_id) tabla = 'cadenas';
      else {
        // La pendiente puede ser de otra sede de la misma cadena.
        const { data: sedes, error: e3 } = await admin.from('studios')
          .select('suscripcion_pendiente_id, subscription_id, owner_auth_user_id')
          .eq('cadena_id', propio.cadena_id).not('suscripcion_pendiente_id', 'is', null).limit(1);
        if (e3) throw new Error(e3.message);
        fila = sedes?.[0] ?? null;
      }
      if (fila?.suscripcion_pendiente_id) {
        subId = fila.suscripcion_pendiente_id as string;
        aplicadaId = fila.subscription_id as string | null;
        titular = fila.owner_auth_user_id as string | null;
        ajena = true;
      }
    }
    // Filas escritas antes de este cambio: la pendiente es la propia suscripción.
    if (!subId && propio.subscription_status === 'incomplete') { subId = aplicadaId; aplicadaId = null; }
    if (!subId) return NextResponse.json({ terminado: true });
    if (ajena && titular !== sesion.userId) {
      return NextResponse.json({ error: 'Ese pago es de otra sede: lo tiene que completar su titular.' }, { status: 403 });
    }

    const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
    const sub = await conLaPrimeraFactura(admin, stripe, await stripe.subscriptions.retrieve(subId, { expand: ['latest_invoice'] }));
    const decision = decidirCompletarPago(sub, aplicadaId === subId);
    switch (decision.tipo) {
      case 'olvidar':
        await olvidarPagoPendiente(admin, tabla, subId);
        return NextResponse.json({ terminado: true });
      case 'pagar':
        return NextResponse.json({ url: decision.url });
      case 'activando':
        // Tocar la metadata hace que Stripe mande `customer.subscription.updated`: el webhook aplica el plan.
        await stripe.subscriptions.update(subId, { metadata: { reconciliar: new Date().toISOString() } });
        return NextResponse.json({ error: 'Tu pago ha llegado y estamos activando el plan. Vuelve a mirar en un minuto.' }, { status: 409 });
      case 'anulado':
        return NextResponse.json({ error: 'Ese pago se anuló sin cobrarse. Escríbenos para dejarlo resuelto.' }, { status: 409 });
      default:
        return NextResponse.json({ error: 'El pago se está procesando. Vuelve a mirar en unos minutos.' }, { status: 409 });
    }
  } catch (err) {
    return errorInterno('billing/completar-pago', err, 'No se ha podido recuperar el pago. Inténtalo de nuevo.');
  }
}
