import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { exigirPermiso } from '@/lib/interno/auth';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { accionInterna } from '@/lib/socios/conservacion-servidor';
import { stripeTentareConfirma } from '@/lib/socios/conservacion-terceros';

/** Circuito Tentare y aprobación de accesos excepcionales. Equipo interno con `admin.full`. Apagada: 404. */
export async function POST(req: NextRequest) {
  const g = await exigirPermiso(req, 'admin.full');
  if ('error' in g) return g.error;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Sin configurar' }, { status: 503 });
  const r = await accionInterna(admin, g.admin, await req.json().catch(() => ({})), undefined, async (solicitudId) => {
    // La tabla no está aún en `db-types`: se regeneran al aplicar la migración.
    const { data, error } = await (admin as unknown as import('@supabase/supabase-js').SupabaseClient)
      .from('conservacion_solicitudes_saas').select('*').eq('id', solicitudId).maybeSingle();
    if (error || !data) return false;
    const clave = process.env.STRIPE_SECRET_KEY;
    const stripe = clave ? new Stripe(clave, { apiVersion: '2026-06-24.dahlia' }) : null;
    return stripeTentareConfirma(
      (data.stripe_resultado as string | null) ?? null,
      { customer: (data.stripe_customer_id as string | null) ?? null, subscription: (data.stripe_subscription_id as string | null) ?? null },
      stripe && {
        clienteBorrado: async (c) => (await stripe.customers.retrieve(c)).deleted === true,
        tieneFacturas: async (c) => (await stripe.invoices.list({ customer: c, limit: 1 })).data.length > 0,
        estadoSuscripcion: async (id) => (await stripe.subscriptions.retrieve(id)).status,
      },
    );
  });
  return NextResponse.json(r.body, { status: r.status });
}
