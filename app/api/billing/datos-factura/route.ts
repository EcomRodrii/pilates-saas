import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { sincronizarClienteFacturacion } from '@/lib/billing/datos-facturacion-cliente';

// Tras guardar Datos fiscales: lleva al cliente de Stripe lo que saldrá en las
// PRÓXIMAS facturas de la suscripción (antes solo se hacía al contratar). No
// emite, cobra ni envía nada, y no toca facturas ya emitidas.
export async function POST(req: NextRequest) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) return NextResponse.json({ aplicado: false });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'Solo el propietario puede cambiar la factura' }, { status: 403 });

  // El estudio y su cliente salen de la sesión y de la BD, nunca del cuerpo.
  const { data: studio, error } = await admin.from('studios').select('*').eq('id', sesion.studioId).single();
  if (error || !studio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });

  // Sin razón social no se manda nada: el nombre que haya en Stripe (tecleado al
  // pagar) podría ser el fiscal y no se pisa con el comercial. La factura de una
  // cadena es de la cadena, no de una sede.
  if (!studio.stripe_customer_id || studio.cadena_id || !studio.razon_social?.trim()) {
    return NextResponse.json({ aplicado: false });
  }

  try {
    const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
    const { errores } = await sincronizarClienteFacturacion(stripe, studio.stripe_customer_id as string, studio);
    if (errores.length) return errorInterno('billing/datos-factura:POST', new Error(errores.join(' · ')), 'No se ha podido actualizar la factura de Tentare.');
    return NextResponse.json({ aplicado: true });
  } catch (err) {
    return errorInterno('billing/datos-factura:POST', err, 'No se ha podido actualizar la factura de Tentare.');
  }
}
