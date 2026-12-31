import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { inngest } from '@/lib/inngest/client';
import { errorInterno } from '@/lib/errores-servidor';
import { hayProtegidos, colaApagada, modoColaImpagos, ticks } from '@/lib/cola/cola';
import { encolarAutomatizacionesDelDia } from '@/lib/inngest/automatizaciones';
import { ticksPendientes } from '@/lib/inngest/valoraciones';
import { encolarImpagosDelDia } from '@/lib/inngest/dunning';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Red de la cola de automatizaciones (cron propuesto en docs/sql-propuesto, sin aplicar): no envía
// nada, solo asegura que la tarea de hoy exista y despierta la cola. Con SUPABASE_CRON_SECRET.
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // También despierta los demás flujos de la cola, que no tienen cron propio.
  if (colaApagada()) {
    // Al soltar una retención pueden quedar tareas guardadas con todo apagado. Sin la tabla (sin migrar), nada.
    const db = getSupabaseAdmin();
    try {
      const pendientes = db ? await ticksPendientes(db) : 0;
      if (pendientes > 0) await inngest.send(ticks(pendientes));
    } catch { /* la cola no existe todavía */ }
    return NextResponse.json({ modo: 'off' });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    // `{"solo":"despertar"}` (cron de 24 h de las campañas): no encola nada, que de noche no se escribe a nadie.
    const { solo } = await req.json().catch(() => ({})) as { solo?: string };
    // Se despierta la cola aunque falle el encolado de algún estudio.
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
      const n = await ticksPendientes(admin);
      if (n > 0) await inngest.send(ticks(n));
    }
    return NextResponse.json({ creadas });
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'cola-automatizaciones' } });
    return errorInterno('cron/cola-automatizaciones:POST', err, 'Error en la cola de automatizaciones.');
  }
}
