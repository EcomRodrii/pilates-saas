import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { diasAsistidos } from '@/lib/student/asistencias-cuenta-servidor';
import { trayectoriaDe } from '@/lib/student/trayectoria';
import type { Periodo } from '@/lib/student/objetivos-reglas';
import { hoyEnEstudio } from '@/lib/utils';

// «Mi trayectoria»: de la CUENTA. El estudio de la petición solo autentica; ningún estudio lee estos totales.
export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-trayectoria', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = new URL(req.url).searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  try {
    const [dias, objetivos] = await Promise.all([
      diasAsistidos(admin, userId),
      admin.from('objetivos_personales').select('periodo, meta, creado_en, quitado_en').eq('auth_user_id', userId),
    ]);
    if (objetivos.error) throw objetivos.error;
    const metas = ((objetivos.data ?? []) as { periodo: Periodo; meta: number; creado_en: string; quitado_en: string | null }[])
      .map((o) => ({ periodo: o.periodo, meta: o.meta, desde: hoyEnEstudio(new Date(o.creado_en)),
        hasta: o.quitado_en ? hoyEnEstudio(new Date(o.quitado_en)) : undefined,
      }));
    return NextResponse.json(trayectoriaDe(dias, hoyEnEstudio(), metas));
  } catch (e) {
    return errorInterno('public/trayectoria:GET', e, 'No se ha podido cargar tu trayectoria.');
  }
}
