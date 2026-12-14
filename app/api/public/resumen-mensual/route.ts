import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { asistenciasDe } from '@/lib/student/asistencias-cuenta-servidor';
import { mesAnterior, resumenDe } from '@/lib/student/resumen-mensual';
import { hoyEnEstudio } from '@/lib/utils';

// El mes pasado de la CUENTA. Ningún estudio lo lee; calculado al vuelo, sin tabla.
export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-resumen-mensual', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = new URL(req.url).searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  try {
    const mes = mesAnterior(hoyEnEstudio());
    return NextResponse.json(resumenDe(await asistenciasDe(sesion.admin, sesion.userId, `${mes}-01`), mes));
  } catch (e) {
    return errorInterno('public/resumen-mensual:GET', e, 'No se ha podido cargar tu mes.');
  }
}
