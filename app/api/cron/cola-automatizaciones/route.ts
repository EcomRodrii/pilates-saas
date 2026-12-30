import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { inngest } from '@/lib/inngest/client';
import { errorInterno } from '@/lib/errores-servidor';
import { modoColaAutomatizaciones, ticks } from '@/lib/cola/cola';
import { encolarAutomatizacionesDelDia } from '@/lib/inngest/automatizaciones';
import { ticksPendientes } from '@/lib/inngest/valoraciones';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Red de la cola de automatizaciones (cron propuesto en docs/sql-propuesto, sin aplicar): no envía
// nada, solo asegura que la tarea de hoy exista y despierta la cola. Con SUPABASE_CRON_SECRET.
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (modoColaAutomatizaciones() === 'off') return NextResponse.json({ modo: 'off' });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    // Se despierta la cola aunque falle el encolado de algún estudio.
    let creadas: number;
    try {
      creadas = await encolarAutomatizacionesDelDia();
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
