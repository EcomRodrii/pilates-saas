import { NextRequest, NextResponse } from 'next/server';
import { errorInterno } from '@/lib/errores-servidor';
import { claveCheckoutLock, liberarCheckoutLock, reclamarCheckoutLock } from '@/lib/billing/checkout-lock';
import { cambiarBaja, type StripeMinimo } from '@/lib/billing/mi-suscripcion/operaciones';
import { cargarContexto } from '@/lib/billing/mi-suscripcion/servidor';
import { motivoDeBaja, notaDeBaja } from '@/lib/billing/mi-suscripcion/motivos';
import { capturar } from '@/lib/analytics';
import { avisarBajaDeSuscripcion } from '@/lib/emails/baja-programada-server';
import * as Sentry from '@sentry/nextjs';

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
  const { admin, stripe, studioId, subscriptionId, esCadena, cadenaId, titularCadena } = c.ctx;

  const body = await req.json().catch(() => null) as { accion?: unknown; motivo?: unknown; detalle?: unknown } | null;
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
      // «Prefiero no responder» no se apunta en Stripe. El detalle no sale de esta nota.
      motivo: notaDeBaja(body?.motivo, body?.detalle),
    });
    if (r.status === 200) {
      const { plan, intervalo } = r.body as { plan: string | null; intervalo: string | null };
      if (accion === 'reactivar') capturar(studioId, { nombre: 'baja_reactivada', props: { plan, intervalo } });
      else capturar(studioId, { nombre: 'baja_programada', props: { plan, intervalo, motivo: motivo.codigo } });
      // Envía el correo de la baja, o quita su constancia al reactivar. El cambio ya está hecho: si
      // esto falla, lo reintenta el webhook de ese mismo cambio.
      await avisarBajaDeSuscripcion(admin, stripe, subscriptionId).catch((err) => {
        Sentry.captureException(err, { tags: { area: 'billing', tipo: 'correo-baja' } });
      });
    }
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    return errorInterno('billing/baja:POST', err, 'No se ha podido confirmar el cambio. Recarga la página en unos segundos para ver cómo ha quedado.');
  } finally {
    await liberarCheckoutLock(admin, claveLock);
  }
}
