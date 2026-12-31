import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { restaurarSnapshot, cargarSnapshot, type BackupRow } from '@/lib/engines/backup-engine';
import { errorInterno } from '@/lib/errores-servidor';
import {
  RESTAURACION_DISPONIBLE, MENSAJE_RESTAURACION_NO_DISPONIBLE, comprobarSedeRestauracion,
} from '@/lib/backups/restauracion';
import { esCopiaSubiendo } from '@/lib/backups/marca-subida';

// Restaurar sobrescribe TODOS los datos actuales del negocio con los del
// backup elegido — irreversible salvo que exista otro backup posterior.
// Solo la propietaria puede hacerlo (recepción/instructoras ni siquiera ven
// esta pantalla, ver RLS de la tabla backups, pero se revalida aquí también
// porque esta ruta usa la service role key, que no pasa por RLS).
export async function POST(req: NextRequest) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Backups no configurados: falta SUPABASE_SERVICE_ROLE_KEY' }, { status: 503 });
  }

  const sesion = await verificarSesionStaff(req);
  if (!sesion) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede restaurar una copia de seguridad' }, { status: 403 });
  }
  // Desactivada hasta que la restauración conserve lo fiscal y respete las
  // supresiones (ver lib/backups/restauracion.ts). 423 = recurso bloqueado.
  if (!RESTAURACION_DISPONIBLE) {
    return NextResponse.json({ error: MENSAJE_RESTAURACION_NO_DISPONIBLE }, { status: 423 });
  }

  // Un cuerpo ilegible no puede acabar en un 500 a medias: se rechaza antes de tocar nada.
  const body = await req.json().catch(() => null);
  const backupId = body?.backupId as string | undefined;
  if (!backupId) {
    return NextResponse.json({ error: 'backupId requerido' }, { status: 400 });
  }
  // Punto 8 de lib/backups/restauracion.ts: la sede que cree activa el cliente se compara en el
  // servidor con la de la sesión. Si falta o no coincide NO se lee ni se restaura nada (fallo seguro).
  const sede = comprobarSedeRestauracion(sesion.studioId, body?.sedeId);
  if (!sede.ok) {
    return NextResponse.json({ error: sede.error }, { status: sede.status });
  }

  const { data: backup, error: readError } = await admin
    .from('backups')
    .select('id, studio_id, storage_key, datos')
    .eq('id', backupId)
    .eq('studio_id', sesion.studioId) // nunca restaurar un backup de otro negocio
    .maybeSingle();
  if (readError || !backup) {
    return NextResponse.json({ error: 'Backup no encontrado' }, { status: 404 });
  }

  // Una copia que no terminó de subirse no se restaura, tampoco pidiéndola por su id.
  if (esCopiaSubiendo(backup.datos)) {
    return NextResponse.json({ error: 'Esta copia no terminó de guardarse y no se puede restaurar.' }, { status: 409 });
  }

  try {
    // El snapshot sale de R2 (backups nuevos) o de la columna datos (antiguos).
    const snapshot = await cargarSnapshot(backup as BackupRow);
    await restaurarSnapshot(admin, sesion.studioId, snapshot, backup.studio_id);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return errorInterno('backups/restore:POST', err, 'No se ha podido restaurar la copia de seguridad.');
  }
}
