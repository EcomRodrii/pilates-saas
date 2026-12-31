import { after, NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { drenarSinFiltrar } from '@/lib/inngest/cola-tick';
import { errorInterno } from '@/lib/errores-servidor';
import { hayProtegidos, colaApagada, modoColaImpagos } from '@/lib/cola/cola';
import { encolarAutomatizacionesDelDia } from '@/lib/inngest/automatizaciones';
import { ticksPendientes } from '@/lib/inngest/valoraciones';
import { encolarImpagosDelDia } from '@/lib/inngest/dunning';

export const dynamic = 'force-dynamic';
// La cola reparte 200 s y el plazo de cada tarea es 600 s: con 300 no quedan dos vivas sobre la misma.
export const maxDuration = 300;

// Ejecutor de la cola por HTTP, sin Inngest (con su cuota agotada la cola sigue saliendo). Con SUPABASE_CRON_SECRET.
// Asegura la tarea de hoy y ejecuta lo pendiente después de responder; lo que no quepa lo coge la pasada siguiente.

async function ejecutarCola(): Promise<void> {
  try {
    await drenarSinFiltrar();
  } catch {
    // Ya queda avisado al drenar; las tareas siguen guardadas.
  }
}

async function trasResponder(): Promise<void> {
  try {
    after(ejecutarCola);
  } catch {
    await ejecutarCola(); // fuera de una petición de Next (pruebas)
  }
}

export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // También ejecuta los demás flujos de la cola, que no tienen cron propio.
  if (colaApagada()) {
    // Al soltar una retención pueden quedar tareas guardadas con todo apagado. Sin la tabla (sin migrar), nada.
    const db = getSupabaseAdmin();
    try {
      if (db && await ticksPendientes(db) > 0) await trasResponder();
    } catch { /* la cola no existe todavía */ }
    return NextResponse.json({ modo: 'off' });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    // `{"solo":"despertar"}` (cron de 24 h de las campañas): no encola nada, que de noche no se escribe a nadie.
    const { solo } = await req.json().catch(() => ({})) as { solo?: string };
    // Se ejecuta la cola aunque falle el encolado de algún estudio.
    let creadas = 0;
    try {
      if (solo !== 'despertar') {
        const ahora = new Date();
        // Impagos, solo pasada su hora de siempre (08:30 UTC). El fallo de uno no deja al otro sin encolar.
        const impagos = (modoColaImpagos() === 'on' || hayProtegidos()) && ahora.getUTCHours() * 60 + ahora.getUTCMinutes() >= 8 * 60 + 30
          ? encolarImpagosDelDia(ahora.toISOString()) : Promise.resolve(0);
        const [automatizaciones, cobros] = await Promise.allSettled([encolarAutomatizacionesDelDia(ahora), impagos]);
        if (automatizaciones.status === 'rejected') throw automatizaciones.reason;
        if (cobros.status === 'rejected') throw cobros.reason;
        creadas = automatizaciones.value;
      }
    } finally {
      if (await ticksPendientes(admin) > 0) await trasResponder();
    }
    return NextResponse.json({ creadas });
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'cola-automatizaciones' } });
    return errorInterno('cron/cola-automatizaciones:POST', err, 'Error en la cola de automatizaciones.');
  }
}
