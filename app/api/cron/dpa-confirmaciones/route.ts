import { NextRequest, NextResponse } from 'next/server';
import { secretoValido } from '@/lib/salud/secreto';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { confirmacionActiva, proveedorDeConfirmacion } from '@/lib/dpa/confirmacion';
import { barrerConfirmacionesPendientes } from '@/lib/dpa/confirmacion-reintentos';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Reintentos automáticos de la confirmación por correo del acuerdo (lib/dpa/confirmacion-reintentos.ts): espera creciente,
// máximo 5 intentos, sin duplicar (reserva atómica + clave de idempotencia). NO está en vercel.json ni se programa solo:
// se lanza por el mismo mecanismo que el resto de crons (Postgres pg_net con SUPABASE_CRON_SECRET) cuando se decida.
// Con DPA_CONFIRMACION_CORREO sin «activa» no hace nada ni llama a ningún proveedor.
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
  try {
    const r = await barrerConfirmacionesPendientes(requireSupabaseAdmin(), {
      activa: confirmacionActiva(process.env), proveedor: proveedorDeConfirmacion(process.env),
      urlPanel: `${base.replace(/\/$/, '')}/configuracion/proteccion-datos`,
    });
    return NextResponse.json(r);
  } catch (e) {
    return errorInterno('cron/dpa-confirmaciones:POST', e, 'Error reintentando confirmaciones del acuerdo.');
  }
}
