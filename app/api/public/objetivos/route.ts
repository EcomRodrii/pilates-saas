import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { diasAsistidos } from '@/lib/student/asistencias-cuenta-servidor';
import { hoyEnEstudio } from '@/lib/utils';
import { hechasEn, inicioDe, metaValida, primerHuecoLibre, type Periodo } from '@/lib/student/objetivos-reglas';

// Objetivos personales: son de la CUENTA. El estudio de la petición solo sirve para
// autenticar; el progreso suma las asistencias de todas sus fichas y solo se lo devuelve a ella.

type Fila = { hueco: number; periodo: Periodo; meta: number; pausado_en: string | null };

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-objetivos-get', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = new URL(req.url).searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  try {
    const { data, error } = await admin.from('objetivos_personales').select('hueco, periodo, meta, pausado_en')
      .eq('auth_user_id', userId).is('quitado_en', null).order('hueco');
    if (error) throw error;
    const filas = (data ?? []) as Fila[];
    const hoy = hoyEnEstudio();
    const desde = [inicioDe('semana', hoy), inicioDe('mes', hoy)].sort()[0];
    const dias = filas.length > 0 ? await diasAsistidos(admin, userId, desde) : [];
    return NextResponse.json({
      objetivos: filas.map((f) => ({ hueco: f.hueco, periodo: f.periodo, meta: f.meta, pausado: f.pausado_en !== null, hechas: hechasEn(f.periodo, dias, hoy) })),
    });
  } catch (e) {
    return errorInterno('public/objetivos:GET', e, 'No se han podido cargar tus objetivos.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-objetivos', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { studioId?: string; accion?: string; hueco?: number; periodo?: Periodo; meta?: number; pausado?: boolean } | null;
  if (!body?.studioId || !body.accion) return errorPeticion('Faltan datos.');
  const sesion = await sesionDeAlumna(req, body.studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  const fallo = (e: unknown) => errorInterno('public/objetivos:POST', e, 'No se ha podido guardar.');

  if (body.accion === 'crear') {
    if (!metaValida(body.periodo, body.meta)) return errorPeticion('Elige una meta válida.');
    const { data, error } = await admin.from('objetivos_personales').select('hueco').eq('auth_user_id', userId).is('quitado_en', null);
    if (error) return fallo(error);
    const hueco = primerHuecoLibre(((data ?? []) as { hueco: number }[]).map((f) => f.hueco));
    if (hueco === null) return errorPeticion('Ya tienes tres objetivos. Quita uno para añadir otro.', 409);
    const { error: eAlta } = await admin.from('objetivos_personales').insert({ auth_user_id: userId, hueco, periodo: body.periodo, meta: body.meta });
    // Dos altas a la vez eligen el mismo hueco: la clave deja pasar una.
    if (eAlta?.code === '23505') return errorPeticion('Ese objetivo ya se estaba guardando. Inténtalo otra vez.', 409);
    if (eAlta) return fallo(eAlta);
    return NextResponse.json({ ok: true });
  }

  if (!Number.isInteger(body.hueco)) return errorPeticion('Faltan datos.');
  if (body.accion === 'pausar') {
    const { error } = await admin.from('objetivos_personales').update({ pausado_en: body.pausado ? new Date().toISOString() : null })
      .eq('auth_user_id', userId).eq('hueco', body.hueco).is('quitado_en', null);
    return error ? fallo(error) : NextResponse.json({ ok: true });
  }
  if (body.accion === 'quitar') {
    const { error } = await admin.from('objetivos_personales').update({ quitado_en: new Date().toISOString() })
      .eq('auth_user_id', userId).eq('hueco', body.hueco).is('quitado_en', null);
    return error ? fallo(error) : NextResponse.json({ ok: true });
  }
  return errorPeticion('Acción no reconocida.');
}
