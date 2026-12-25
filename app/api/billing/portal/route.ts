import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { leerCadenaDeLaSede, clienteDelPortal } from '@/lib/billing/sede-incluida-en-cadena';

// Portal de facturación de Stripe: la propietaria gestiona/cancela su
// suscripción, cambia la tarjeta y ve sus facturas del SaaS. El cambio de plan está apagado en Stripe.
export async function POST(req: NextRequest) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) {
    return NextResponse.json({ error: 'Stripe no configurado' }, { status: 503 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede gestionar la suscripción' }, { status: 403 });
  }

  const { data: studio } = await admin
    .from('studios').select('stripe_customer_id, cadena_id').eq('id', sesion.studioId).single();
  if (!studio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });

  const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  try {
    // Plan CADENA: el customer de Stripe vive en `cadenas`, no en `studios`
    // (una sola suscripción cubre todas las sedes) — ver app/api/billing/checkout.
    // Si la cadena paga, manda su cliente aunque la sede tenga uno propio de un
    // plan individual anterior: ver `clienteDelPortal`.
    const cadena = await leerCadenaDeLaSede(admin, studio.cadena_id as string | null);
    const customerId = clienteDelPortal(studio.stripe_customer_id as string | null, cadena);
    if (!customerId) {
      return NextResponse.json({ error: 'Este estudio aún no tiene suscripción' }, { status: 409 });
    }
    // En el portal de la cadena se puede cancelar: como la baja, solo quien la contrató.
    if (customerId === cadena?.clienteStripe) {
      const { data: fila, error } = await admin
        .from('cadenas').select('owner_auth_user_id').eq('id', studio.cadena_id as string).maybeSingle();
      if (error) throw new Error(`leer cadena: ${error.message}`);
      const titular = (fila as { owner_auth_user_id: string | null } | null)?.owner_auth_user_id;
      if (titular && titular !== sesion.userId) {
        return NextResponse.json({ error: 'Tu sede va con el plan Cadena: la suscripción la gestiona quien contrató la cadena.' }, { status: 403 });
      }
    }

    const body = await req.json().catch(() => null) as { flujo?: unknown } | null;
    const parametros = { customer: customerId, return_url: `${appUrl}/suscripcion` };
    // El botón de los avisos de impago lleva derecho al cambio de tarjeta. Si el portal no tiene
    // activado ese flujo (se configura en Stripe, no aquí), se abre el portal de siempre: la
    // propietaria llega igual, con un clic más, en vez de un error.
    if (body?.flujo === 'metodo_pago') {
      try {
        const directo = await stripe.billingPortal.sessions.create({ ...parametros, flow_data: { type: 'payment_method_update' } });
        return NextResponse.json({ url: directo.url });
      } catch (err) {
        console.warn('[billing/portal] flujo metodo_pago no disponible, portal normal', (err as Error).message);
      }
    }
    const portal = await stripe.billingPortal.sessions.create(parametros);

    return NextResponse.json({ url: portal.url });
  } catch (err) {
    return errorInterno('billing/portal:POST', err, 'No se pudo abrir el portal de facturación. Inténtalo de nuevo más tarde.');
  }
}
