import { NextRequest, NextResponse } from 'next/server';
import { evidenciaAutenticacionDeLaSesion, verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { confirmacionActiva, proveedorDeConfirmacion } from '@/lib/dpa/confirmacion';
import { reintentarConfirmacion } from '@/lib/dpa/confirmacion-servidor';

// Reintento de la confirmación por correo de la aceptación del acuerdo, cuando el envío falló tras guardar la aceptación
// (volver a aceptar devuelve YA_ACEPTADA). NO firma ni crea nada: reutiliza `confirmarAceptacion` (idempotente).
// Solo la PROPIETARIA del estudio de la sesión, con doble factor (aal2). El envío real sigue apagado salvo
// DPA_CONFIRMACION_CORREO=activa; apagado, no llama a ningún proveedor.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'estudio-dpa-confirmacion', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'Solo la propietaria puede reintentar la confirmación' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const aut = await evidenciaAutenticacionDeLaSesion(req, sesion.userId);
  if (aut?.nivel !== 'aal2') {
    return NextResponse.json({ error: 'Hace falta verificar tu identidad con doble factor.', codigo: 'SEGUNDO_FACTOR_REQUERIDO' }, { status: 403 });
  }
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
  let r;
  try {
    r = await reintentarConfirmacion(admin, {
      studioId: sesion.studioId, activa: confirmacionActiva(process.env), proveedor: proveedorDeConfirmacion(process.env),
      urlPanel: `${base.replace(/\/$/, '')}/configuracion/proteccion-datos`,
    });
  } catch (e) { return errorInterno('estudio/dpa:reintento', e, 'No se ha podido reintentar la confirmación.'); }
  if (!r.ok) return NextResponse.json({ error: 'Este estudio no tiene ninguna aceptación del acuerdo.', codigo: 'SIN_ACEPTACION' }, { status: 404 });
  // Auditoría: quién (sesión entera) y qué cambió. Sin cambio de estado/intentos no hay nada que anotar.
  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'dpa_confirmaciones', filaId: r.aceptacionId, operacion: 'UPDATE',
    antes: { estado: r.antes.estado, intentos: r.antes.intentos }, despues: { estado: r.despues.estado, intentos: r.despues.intentos },
    contexto: { accion: 'DPA_CONFIRMACION_REINTENTADA' },
  });
  return NextResponse.json({ aceptacionId: r.aceptacionId, confirmacion: r.despues.estado, enviado: r.despues.enviado });
}
