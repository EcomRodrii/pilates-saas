import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { CONSERVACION_ACTIVA } from '@/lib/socios/conservacion-acceso';
import { accionConservacion } from '@/lib/socios/conservacion-servidor';
import { stripeSigueBorrado } from '@/lib/socios/conservacion-terceros';

/** Conservación de una supresión (circuito B2C). Apagada: 404 (`lib/socios/conservacion-servidor.ts`). */
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Sin configurar' }, { status: 503 });
  const r = await accionConservacion(admin, sesion, await req.json().catch(() => ({})), CONSERVACION_ACTIVA, async (studioId, solicitudId, sinAcceso) => {
    const clave = process.env.STRIPE_SECRET_KEY;
    if (!clave) return false;
    const stripe = new Stripe(clave, { apiVersion: '2026-06-24.dahlia' });
    const { data: solicitud, error } = await admin.from('solicitudes_derechos').select('socio_id')
      .eq('studio_id', studioId).eq('id', solicitudId).maybeSingle();
    if (error || !solicitud) return false;
    return stripeSigueBorrado({
      cuentas: async () => {
        const { data, error: e } = await admin.from('studios').select('stripe_account_id, stripe_account_id_anterior').eq('id', studioId).maybeSingle();
        if (e) throw e;
        return [data?.stripe_account_id, data?.stripe_account_id_anterior].filter((c): c is string => !!c);
      },
      pagos: async () => {
        const pagos: string[] = [];
        for (let desde = 0; ; desde += 500) {
          const { data, error: e } = await admin.from('recibos').select('stripe_payment_intent_id')
            .eq('studio_id', studioId).eq('socio_id', solicitud.socio_id).not('stripe_payment_intent_id', 'is', null)
            .order('id').range(desde, desde + 499);
          if (e) throw e;
          pagos.push(...(data ?? []).map((x) => x.stripe_payment_intent_id as string));
          if ((data ?? []).length < 500) return pagos;
        }
      },
      clienteDelPago: async (pago, cuenta) => {
        const c = (await stripe.paymentIntents.retrieve(pago, undefined, { stripeAccount: cuenta })).customer;
        return typeof c === 'string' ? c : c?.id ?? null;
      },
      clienteBorrado: async (cliente, cuenta) => (await stripe.customers.retrieve(cliente, undefined, { stripeAccount: cuenta })).deleted === true,
    }, sinAcceso);
  });
  return NextResponse.json(r.body, { status: r.status });
}
