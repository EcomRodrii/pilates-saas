import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { errorInterno } from '@/lib/errores-servidor';
import { diasAsistidos } from '@/lib/student/asistencias-cuenta-servidor';
import { marcoDe, marcoReto } from '@/lib/student/reto';
import { COLORES, MARCOS, desbloqueado, nivelDe } from '@/lib/student/nivel';

// Lo que un estudio ve de la identidad global de SU clienta, y solo si ella lo ha activado:
// nivel, color y marco. Nunca el número de clases, el XP ni en qué otros estudios entrena.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await enforceRateLimit(req, 'socios-perfil-global', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const { id } = await params;
  const oculto = () => NextResponse.json({ visible: false }, { headers: { 'Cache-Control': 'no-store' } });
  try {
    const socio = await admin.from('socios').select('auth_user_id').eq('id', id).eq('studio_id', sesion.studioId).is('borrado_en', null).maybeSingle();
    if (socio.error) throw socio.error;
    const userId = (socio.data as { auth_user_id: string | null } | null)?.auth_user_id;
    if (!userId) return oculto();
    const fila = await admin.from('perfil_global').select('color, marco, visible_estudios, clases_extra').eq('auth_user_id', userId).maybeSingle();
    if (fila.error) throw fila.error;
    const p = fila.data as { color: string | null; marco: string | null; visible_estudios: boolean; clases_extra: number | null } | null;
    if (!p?.visible_estudios) return oculto();
    const nivel = nivelDe((await diasAsistidos(admin, userId)).length + (p.clases_extra ?? 0));
    return NextResponse.json({
      visible: true, nivel,
      color: desbloqueado(COLORES, p.color, nivel)?.valor ?? null,
      marco: (marcoReto(p.marco) ? marcoDe(p.marco) : desbloqueado(MARCOS, p.marco, nivel))?.valor ?? null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorInterno('socios/perfil-global:GET', e, 'No se ha podido cargar su nivel.');
  }
}
