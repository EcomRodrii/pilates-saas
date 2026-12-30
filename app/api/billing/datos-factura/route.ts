import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { sincronizarClienteFacturacion } from '@/lib/billing/datos-facturacion-cliente';
import { leerCadenaDeLaSede, clienteDelPortal } from '@/lib/billing/sede-incluida-en-cadena';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';

// Tras guardar Datos fiscales: lleva al cliente de Stripe lo que saldrá en las
// PRÓXIMAS facturas de la suscripción (antes solo se hacía al contratar). No
// emite, cobra ni envía nada, y no toca facturas ya emitidas.
export async function POST(req: NextRequest) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX') || !comprobarModoStripe().puedeCobrar) return NextResponse.json({ aplicado: false });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'Solo el propietario puede cambiar la factura' }, { status: 403 });

  // El estudio y su cliente salen de la sesión y de la BD, nunca del cuerpo.
  const { data: studio, error } = await admin.from('studios').select('*').eq('id', sesion.studioId).single();
  if (error || !studio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });

  try {
    // Solo si quien paga es ESTE estudio: la factura de una cadena es de la cadena.
    const cadena = await leerCadenaDeLaSede(admin, studio.cadena_id as string | null);
    const customerId = studio.stripe_customer_id as string | null;
    if (!customerId || clienteDelPortal(customerId, cadena) !== customerId || cadena?.clienteStripe === customerId) {
      return NextResponse.json({ aplicado: false });
    }
    // Sin razón social no se toca el nombre (el tecleado al pagar puede ser el fiscal),
    // pero sí se retira el nombre comercial que se hubiera añadido.
    const razon = (studio.razon_social as string | null)?.trim();
    const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
    const { errores } = await sincronizarClienteFacturacion(stripe, customerId, { ...studio, nombre: razon ? studio.nombre : null });
    if (errores.length) return errorInterno('billing/datos-factura:POST', new Error(errores.join(' · ')), 'No se ha podido actualizar la factura de Tentare.');
    return NextResponse.json({ aplicado: Boolean(razon) });
  } catch (err) {
    return errorInterno('billing/datos-factura:POST', err, 'No se ha podido actualizar la factura de Tentare.');
  }
}
