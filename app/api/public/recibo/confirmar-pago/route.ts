import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { esReciboCobrable } from '@/lib/billing/deuda-recibo';
import { pagoOnlineDeRenovacionPermitido } from '@/lib/billing/renovar-plan-reglas';
import { renovacionDePagoUnico } from '@/lib/billing/recibo-pago-unico';
import { cancelarPagoPorConfirmar, PI_CON_DINERO } from '@/lib/billing/confirmacion-pago';
import { bloqueoPorModoPrueba } from '@/lib/payments/modo-prueba';

// «Confirmar pago»: entrega a la titular el MISMO PaymentIntent que el banco pidió confirmar.
// Nunca crea un cobro ni marca nada pagado: eso lo dice el webhook. Con `otraTarjeta`, cancela
// ese intento para que pueda pagar de la forma de siempre.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'recibo-confirmar-pago', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const key = process.env.STRIPE_SECRET_KEY;
  const admin = getSupabaseAdmin();
  if (!key || !admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const body = await req.json().catch(() => null) as { studioId?: unknown; reciboId?: unknown; otraTarjeta?: unknown } | null;
  const studioId = typeof body?.studioId === 'string' ? body.studioId : '';
  const reciboId = typeof body?.reciboId === 'string' ? body.reciboId : '';
  if (!studioId || !reciboId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const usuario = await verificarUsuarioSupabase(req);
  if (!usuario) return NextResponse.json({ error: 'Tu sesión ha caducado. Vuelve a entrar.' }, { status: 401 });

  try {
    const socioId = await socioAutenticado(usuario.userId, studioId);
    const { data: recibo, error } = await admin.from('recibos')
      .select('socio_id, estado, importe, importe_devuelto, reembolso_stripe_id, reembolso_solicitado_en, es_renovacion, suscripcion_id, cobro_off_session_clave, cobro_mostrador_pi, confirmacion_pendiente_desde, stripe_payment_intent_id')
      .eq('id', reciboId).eq('studio_id', studioId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!recibo || !socioId || recibo.socio_id !== socioId) return NextResponse.json({ error: 'Recibo no encontrado' }, { status: 404 });
    const piId = recibo.stripe_payment_intent_id as string | null;
    if (recibo.estado !== 'PENDIENTE' || !recibo.confirmacion_pendiente_desde || !piId
      || !esReciboCobrable(recibo as Parameters<typeof esReciboCobrable>[0])) {
      return NextResponse.json({ error: 'Este pago ya no está por confirmar.' }, { status: 409 });
    }
    if (recibo.cobro_off_session_clave || recibo.cobro_mostrador_pi) return NextResponse.json({ estado: 'procesando' });
    let renovada: { plan_id?: unknown; bolsas?: unknown } | null = null;
    if (recibo.es_renovacion === true && recibo.suscripcion_id) {
      const { data: cuota, error: e2 } = await admin.from('suscripciones')
        .select('estado, plan_id, bolsas').eq('id', recibo.suscripcion_id as string).eq('studio_id', studioId).maybeSingle();
      if (e2) throw new Error(e2.message);
      if (!pagoOnlineDeRenovacionPermitido({ es_renovacion: true }, (cuota?.estado as string | null) ?? null)) {
        return NextResponse.json({ error: 'Tu plan está en pausa: no se cobra.' }, { status: 409 });
      }
      renovada = cuota;
    }
    const { data: studio, error: e3 } = await admin.from('studios').select('stripe_account_id').eq('id', studioId).maybeSingle();
    if (e3) throw new Error(e3.message);
    const cuenta = studio?.stripe_account_id as string | null | undefined;
    if (!cuenta) return NextResponse.json({ error: 'El estudio no cobra online ahora mismo.' }, { status: 409 });

    const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
    const pi = await stripe.paymentIntents.retrieve(piId, {}, { stripeAccount: cuenta });
    if (pi.metadata?.reciboId !== reciboId) return NextResponse.json({ error: 'Este pago no corresponde a este recibo.' }, { status: 409 });
    if (PI_CON_DINERO.has(pi.status)) return NextResponse.json({ estado: 'procesando' });

    // Terminar el 3DS cobraría la renovación de un bono que ya no se recarga. Va después de mirar el pago, y ni lo
    // cancela ni lo suelta: solo si ya no puede cobrarse se invita a comprar otro, que si no serían dos pagos.
    if (renovada) {
      const pagoUnico = await renovacionDePagoUnico(admin, studioId, renovada);
      if (pagoUnico === null) throw new Error('No se ha podido comprobar la tarifa');
      if (pagoUnico) {
        const error = pi.status === 'canceled'
          ? 'Este bono es de pago único. Para tener otro, cómpralo de nuevo.'
          : 'Este bono es de pago único y no se renueva: no completes este pago. Antes de comprar otro, pregunta a tu estudio.';
        return NextResponse.json({ error, codigo: 'BONO_DE_PAGO_UNICO' }, { status: 409 });
      }
    }

    const soltar = async () => {
      const { error: e4 } = await admin.from('recibos').update({ stripe_payment_intent_id: null })
        .eq('id', reciboId).eq('studio_id', studioId).eq('estado', 'PENDIENTE').eq('stripe_payment_intent_id', piId);
      if (e4) throw new Error(e4.message);
      return NextResponse.json({ estado: 'otra_tarjeta' });
    };
    if (pi.status === 'canceled') return soltar();
    const metodo = pi.payment_method ?? pi.last_payment_error?.payment_method ?? null;
    const paymentMethodId = typeof metodo === 'string' ? metodo : metodo?.id;
    // Se cancela antes de soltarlo si cambió de importe, pide otra tarjeta o no se puede
    // confirmar desde aquí: un intento vivo sin referencia podría cobrarse dos veces.
    if (body?.otraTarjeta === true || pi.amount !== Math.round(Number(recibo.importe) * 100)
      || !paymentMethodId || !pi.client_secret) {
      const r = await cancelarPagoPorConfirmar(stripe, cuenta, piId);
      if (r === 'CON_DINERO') return NextResponse.json({ estado: 'procesando' });
      if (r !== 'CANCELADO') return NextResponse.json({ error: 'No hemos podido preparar el pago. Inténtalo en un momento.' }, { status: 503 });
      return soltar();
    }
    // Entregar el secreto es dejar que se cobre de verdad.
    const enPrueba = await bloqueoPorModoPrueba(admin, studioId);
    if (enPrueba) return NextResponse.json({ error: enPrueba }, { status: 409 });
    return NextResponse.json({ estado: 'confirmar', clientSecret: pi.client_secret, paymentMethodId });
  } catch (err) {
    // No se sabe en qué quedó un pago ya iniciado: nunca se invita a repetirlo.
    return errorInterno('public/recibo/confirmar-pago', err, 'No hemos podido comprobar tu pago. No vuelvas a pagar: espera unos minutos y míralo otra vez.');
  }
}
