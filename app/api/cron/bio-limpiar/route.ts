import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { barrerBio } from '@/lib/bio/archivos';
import { errorInterno } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Borra los archivos de Tentare Bio que ya no cita nadie. Cada hora por pg_cron + pg_net, y solo si hay archivos
// (migración 20261231140000). No mira BIO_ESTUDIO: apagarla no puede dejar de borrar.
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Service role no configurada' }, { status: 503 });
  try {
    const resumen = await barrerBio(admin);
    if (resumen.errores) Sentry.captureMessage('bio: archivos sin borrar', { level: 'error', tags: { cron: 'bio-limpiar' }, extra: resumen });
    return NextResponse.json(resumen, { status: resumen.errores ? 500 : 200 });
  } catch (e) {
    return errorInterno('cron:bio-limpiar', e, 'No se ha podido limpiar.');
  }
}
