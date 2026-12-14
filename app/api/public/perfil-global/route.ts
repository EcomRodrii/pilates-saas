import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { marcoReto, retosConseguidos } from '@/lib/student/reto';
import { asistenciasDe } from '@/lib/student/asistencias-cuenta-servidor';
import { COLORES, MARCOS, TITULOS, desbloqueado, nivelDe, progresoDe, siguientePremioNivel } from '@/lib/student/nivel';

// Su nivel y lo que lleva puesto. De la CUENTA; el estudio de la petición solo autentica.

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-perfil-global-get', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = new URL(req.url).searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  try {
    const [dias, fila] = await Promise.all([
      asistenciasDe(admin, userId),
      admin.from('perfil_global').select('color, marco, titulo, visible_estudios').eq('auth_user_id', userId).maybeSingle(),
    ]);
    if (fila.error) throw fila.error;
    const p = fila.data as { color: string | null; marco: string | null; titulo: string | null; visible_estudios: boolean } | null;
    return NextResponse.json({ ...progresoDe(dias.length), color: p?.color ?? null, marco: p?.marco ?? null, titulo: p?.titulo ?? null, premio: siguientePremioNivel(dias.length), retos: retosConseguidos(dias), visible: p?.visible_estudios === true });
  } catch (e) {
    return errorInterno('public/perfil-global:GET', e, 'No se ha podido cargar tu nivel.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-perfil-global', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { studioId?: string; color?: string | null; marco?: string | null; titulo?: string | null; visible?: boolean } | null;
  if (!body?.studioId) return errorPeticion('Faltan datos.');
  const sesion = await sesionDeAlumna(req, body.studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  try {
    const clases = await asistenciasDe(admin, userId);
    const nivel = nivelDe(clases.length);
    const cambios: Record<string, unknown> = { auth_user_id: userId, actualizado_en: new Date().toISOString() };
    for (const [campo, lista] of [['color', COLORES], ['marco', MARCOS], ['titulo', TITULOS]] as const) {
      const v = body[campo];
      if (v === undefined) continue;
      const deReto = campo === 'marco' && marcoReto(v) && retosConseguidos(clases).includes(v as string);
      if (v !== null && !deReto && !desbloqueado(lista, v, nivel)) return errorPeticion('Aún no lo tienes desbloqueado.', 403);
      cambios[campo] = v;
    }
    if (typeof body.visible === 'boolean') cambios.visible_estudios = body.visible;
    const { error } = await admin.from('perfil_global').upsert(cambios, { onConflict: 'auth_user_id' });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorInterno('public/perfil-global:POST', e, 'No se ha podido guardar.');
  }
}
