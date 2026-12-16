import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { exigirPermiso } from '@/lib/interno/auth';
import { registrar } from '@/lib/interno/auditoria';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(req: NextRequest) {
  const g = await exigirPermiso(req, 'app.moderate');
  if ('error' in g) return g.error;
  const admin = getSupabaseAdmin();
  if (!admin) return errorPeticion('Servidor no configurado.', 503);
  const cursor = req.nextUrl.searchParams.get('cursor');
  if (cursor && !uuid.test(cursor)) return errorPeticion('Cursor no válido.');
  let q = admin.from('nombres_usuario').select('auth_user_id,nombre,estado,elegido,cambios')
    .eq('estado', 'pending_review').order('auth_user_id').limit(100);
  if (cursor) q = q.gt('auth_user_id', cursor);
  const { data, error } = await q;
  if (error) return errorInterno('moderacion-usuarios:get', error, 'No se ha podido cargar la revisión.');
  if (data.length) await registrar(admin, req, { actor: g.admin, accion: 'usuario.revision.leida', resumen: `Consultó ${data.length} usuarios pendientes de revisión.` });
  return NextResponse.json({ usuarios: data, cursor: data.length === 100 ? data.at(-1)?.auth_user_id : null }, { headers });
}

export async function POST(req: NextRequest) {
  const g = await exigirPermiso(req, 'app.moderate');
  if ('error' in g) return g.error;
  const limited = await enforceRateLimit(req, 'moderacion-usuarios', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const admin = getSupabaseAdmin();
  if (!admin) return errorPeticion('Servidor no configurado.', 503);
  const b = await req.json().catch(() => null);
  if (!b || !['regla', 'revisar', 'excepcion', 'revocar'].includes(b.accion)
    || typeof b.motivo !== 'string' || b.motivo.trim().length < 10 || b.motivo.length > 1000
    || (b.accion !== 'regla' && (typeof b.cuenta !== 'string' || !uuid.test(b.cuenta)))
    || (b.nombre != null && typeof b.nombre !== 'string')
    || (b.accion === 'excepcion' && typeof b.nombre !== 'string')
    || (b.accion === 'regla' && (typeof b.nombre !== 'string' || !/^[a-z0-9]{3,20}$/.test(b.nombre)
      || !['reservado', 'estudio', 'abuso', 'permitido'].includes(b.tipo)
      || (b.modo != null && !['exacto', 'contiene'].includes(b.modo))
      || (b.activo != null && typeof b.activo !== 'boolean')
      || (b.tipo === 'estudio' && (typeof b.studioId !== 'string' || b.studioId.length < 1 || b.studioId.length > 200))
      || (b.tipo !== 'estudio' && b.studioId != null)))) return errorPeticion('Revisa los datos de moderación y añade un motivo.');
  const { error } = await admin.rpc('moderar_nombre_usuario', {
    p_actor: g.admin.userId, p_accion: b.accion, p_motivo: b.motivo,
    p_cuenta: b.cuenta ?? null, p_nombre: b.nombre ?? null, p_tipo: b.tipo ?? null,
    p_modo: b.modo ?? 'exacto', p_studio: b.studioId ?? null, p_activo: b.activo ?? true,
  });
  if (error?.code === '42501') return errorPeticion('No autorizado.', 403);
  if (error?.code === '23514' || error?.code === '23503' || error?.code === '22023') return errorPeticion('Revisa los datos de moderación.');
  if (error) return errorInterno('moderacion-usuarios:post', error, 'No se ha podido guardar la decisión.');
  return NextResponse.json({ ok: true }, { headers });
}
