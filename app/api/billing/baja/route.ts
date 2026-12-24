import { NextRequest, NextResponse } from 'next/server';
import { errorInterno } from '@/lib/errores-servidor';
import { claveCheckoutLock, liberarCheckoutLock, reclamarCheckoutLock } from '@/lib/billing/checkout-lock';
import { cambiarBaja, type StripeMinimo } from '@/lib/billing/mi-suscripcion/operaciones';
import { cargarContexto } from '@/lib/billing/mi-suscripcion/servidor';
import { motivoDeBaja } from '@/lib/billing/mi-suscripcion/motivos';
import { capturar } from '@/lib/analytics';
import { enviarEmailBajaProgramada } from '@/lib/emails/baja-programada-server';

export const dynamic = 'force-dynamic';

// Cancelar y reactivar, los dos del lado de Stripe y sin tocar dinero:
//   · `programar`: la baja se aplica AL FINAL del periodo ya pagado (`cancel_at_period_end`). Hasta
//     entonces el acceso sigue entero: no se quita ningún derecho antes de que corresponda.
//   · `reactivar`: quita la baja programada. Sin cobro (el periodo ya estaba pagado).
// El estado de nuestra fila lo sigue el webhook; la lógica (y la relectura de Stripe para confirmar)
// vive en `lib/billing/mi-suscripcion/operaciones.ts`, probada con un Stripe falso.
export async function POST(req: NextRequest) {
  const c = await cargarContexto(req, 'billing-baja', { max: 5, cobra: false });
  if (!c.ok) return c.respuesta;
  const { admin, stripe, studioId, subscriptionId, esCadena, cadenaId, titularCadena, email } = c.ctx;

  const body = await req.json().catch(() => null) as { accion?: unknown; motivo?: unknown } | null;
  const accion = body?.accion;
  if (accion !== 'programar' && accion !== 'reactivar') return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 });
  const motivo = motivoDeBaja(body?.motivo);

  // El mismo cerrojo que usa el checkout de esa suscripción.
  const claveLock = esCadena && cadenaId ? claveCheckoutLock('cadena', cadenaId) : claveCheckoutLock('studio', studioId);
  if (!(await reclamarCheckoutLock(admin, claveLock))) {
    return NextResponse.json({ error: 'Ya hay un cambio de tu suscripción en marcha. Espera unos segundos.' }, { status: 409 });
  }
  try {
    const r = await cambiarBaja(stripe as unknown as StripeMinimo, {
      subscriptionId, esCadena, titularCadena, accion,
      // «Prefiero no responder» no se apunta en Stripe.
      motivo: motivo.codigo === 'sin_respuesta' ? undefined : motivo.texto,
    });
    if (r.status === 200 && accion === 'programar') {
      const { plan, intervalo, accesoHasta } = r.body as { plan: string | null; intervalo: string | null; accesoHasta: string | null };
      capturar(studioId, { nombre: 'baja_programada', props: { plan, intervalo, motivo: motivo.codigo } });
      const { data: estudio } = await admin.from('studios').select('nombre').eq('id', studioId).maybeSingle();
      if (email) await enviarEmailBajaProgramada({ to: email, estudioNombre: (estudio?.nombre as string | undefined) ?? 'tu estudio', cadena: esCadena, accesoHasta });
    }
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    return errorInterno('billing/baja:POST', err, 'No se ha podido confirmar el cambio. Recarga la página en unos segundos para ver cómo ha quedado.');
  } finally {
    await liberarCheckoutLock(admin, claveLock);
  }
}
