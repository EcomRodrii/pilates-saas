import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { puedeVerFinanzas } from '@/lib/permisos-reglas';
import { cursorDesde, leerMovimientosBono } from '@/lib/student/mis-bonos-servidor';
import type { Rol } from '@/lib/types';

export const dynamic = 'force-dynamic';

// El libro del saldo de UNA membresía, para el equipo (Membresías → Contratadas → detalle, 21-dic-2026). Solo LECTURA.
//
// Lee con el mismo servidor que la app de la alumna (`leerMovimientosBono`: ledger `movimientos_derecho`, sus reservas
// y si el libro cuadra), así que las dos ven las mismas filas. Permiso: el de ver finanzas, el mismo que la RLS del
// libro (`puede_ver_finanzas()`, migr 20261002133851). El estudio sale SIEMPRE de la sesión; la persona, de la propia
// suscripción de ese estudio (un id de otro estudio contesta como uno que no existe).
//
// POST y no GET para que el id no viaje en la URL ni en los logs del CDN.
//
// `cuadra` sale de `ledger_conciliacion`, que la RLS no concede a `authenticated`: es un booleano del propio estudio,
// para los roles de finanzas, y se da a propósito (el detalle avisa si el historial no explica el saldo vigente).
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeVerFinanzas(sesion.rol as Rol)) {
    return NextResponse.json({ error: 'Tu rol no puede ver el saldo de las membresías', codigo: 'SIN_PERMISO' }, { status: 403 });
  }
  const limitado = await enforceRateLimit(req, 'membresias-movimientos', { max: 60, windowSeconds: 60 }, sesion.userId);
  if (limitado) return limitado;

  const body = await req.json().catch(() => null) as { suscripcionId?: unknown; limite?: unknown; antes?: unknown } | null;
  const suscripcionId = typeof body?.suscripcionId === 'string' ? body.suscripcionId.trim() : '';
  if (!suscripcionId || suscripcionId.length > 100) return errorPeticion('Falta la membresía.');
  const limite = typeof body?.limite === 'number' && Number.isInteger(body.limite) ? Math.min(50, Math.max(1, body.limite)) : 10;
  const antes = cursorDesde(body?.antes);

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const { data: sus, error } = await admin.from('suscripciones').select('id, socio_id')
      .eq('studio_id', sesion.studioId).eq('id', suscripcionId).maybeSingle();
    if (error) throw error;
    const socioId = (sus as { socio_id?: string | null } | null)?.socio_id;
    if (!sus || !socioId) return errorPeticion('Esa membresía no existe.', 404);
    const r = await leerMovimientosBono(admin, { studioId: sesion.studioId, socioId, bonoId: suscripcionId, limite, antes });
    return NextResponse.json(r);
  } catch (e) {
    return errorInterno('membresias-movimientos', e, 'No se ha podido leer el saldo de la membresía.');
  }
}
