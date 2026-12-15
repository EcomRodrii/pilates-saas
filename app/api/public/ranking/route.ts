import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { amigasActivas, sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { decoracionDe } from '@/lib/social/decoracion-servidor';
import { MINIMO_AGREGADO, MINIMO_PARTICIPANTES, clasificar, completaron, puedeSerMayor, semanasDe } from '@/lib/student/ranking';
import { META_RETO, RETO_DESDE, estadoReto } from '@/lib/student/reto';
import { hoyEnEstudio } from '@/lib/utils';

// Ranking de constancia del estudio, este mes. Voluntario y recíproco: solo lo ve quien está dentro.
// Sigue el interruptor social del estudio (amigas). Nunca enseña clases ni fechas: semanas y puesto.

type Participante = { id: string; nombre: string; apellidos: string | null; fecha_nacimiento: string | null };

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-ranking-get', { max: 30, windowSeconds: 60 });
  if (limited) return limited;
  const params = new URL(req.url).searchParams;
  const studioId = params.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, socioId } = sesion;
  try {
    const propia = await admin.from('socios').select('ranking_desde').eq('id', socioId).eq('studio_id', studioId).maybeSingle();
    if (propia.error) throw propia.error;
    const apuntada = !!(propia.data as { ranking_desde: string | null } | null)?.ranking_desde;
    // Su reto es suyo: se ve esté o no en el grupo.
    const hoy = hoyEnEstudio();
    const mias = await admin.from('reservas').select('sesiones!inner(inicio)')
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ASISTIDA')
      .gte('sesiones.inicio', new Date(Date.parse(`${hoy.slice(0, 7)}-01T00:00:00Z`) - 86_400_000).toISOString());
    if (mias.error) throw mias.error;
    const reto = estadoReto(((mias.data ?? []) as unknown as { sesiones: { inicio: string } }[]).map((m) => hoyEnEstudio(new Date(m.sesiones.inicio))), hoy);
    // Para la comunidad: cuántas completaron el reto del mes pasado. Solo la cifra, y solo si no señala a nadie.
    if (params.get('club') === '1') {
      const pasado = new Date(Date.parse(`${hoy.slice(0, 7)}-01T12:00:00Z`) - 86_400_000).toISOString().slice(0, 7);
      if (pasado < RETO_DESDE) return NextResponse.json({ reto, completaron: null });
      const todas = new Map<string, string[]>();
      for (let de = 0; ; de += 500) {
        const { data, error } = await admin.from('reservas').select('id, socio_id, sesiones!inner(inicio)')
          .eq('studio_id', studioId).eq('estado', 'ASISTIDA')
          .gte('sesiones.inicio', new Date(Date.parse(`${pasado}-01T00:00:00Z`) - 86_400_000).toISOString())
          .lt('sesiones.inicio', new Date(Date.parse(`${hoy.slice(0, 7)}-02T00:00:00Z`)).toISOString())
          .order('id').range(de, de + 499);
        if (error) throw error;
        const filas = (data ?? []) as unknown as { socio_id: string; sesiones: { inicio: string } }[];
        for (const r of filas) todas.set(r.socio_id, [...(todas.get(r.socio_id) ?? []), hoyEnEstudio(new Date(r.sesiones.inicio))]);
        if (filas.length < 500) break;
      }
      const n = completaron(todas, pasado, META_RETO);
      return NextResponse.json({ reto, completaron: n >= MINIMO_AGREGADO ? { mes: pasado, n } : null });
    }
    // `apuntada` va también apagado: siempre tiene que poder salirse.
    if (!(await amigasActivas(admin, studioId, socioId))) return NextResponse.json({ activo: false, apuntada, reto });
    // A quien no está dentro no se le dice ni cuántas son.
    if (!apuntada) return NextResponse.json({ activo: true, reto, apuntada, participantes: 0, minimo: MINIMO_PARTICIPANTES, filas: [] });

    const participantes: Participante[] = [];
    for (let de = 0; ; de += 500) {
      const { data, error } = await admin.from('socios').select('id, nombre, apellidos, fecha_nacimiento')
        .eq('studio_id', studioId).not('ranking_desde', 'is', null).is('borrado_en', null).neq('activo', false)
        .is('amigas_suspendidas_en', null).not('auth_user_id', 'is', null).order('id').range(de, de + 499);
      if (error) throw error;
      const tanda = (data ?? []) as Participante[];
      participantes.push(...tanda.filter((p) => puedeSerMayor(p.fecha_nacimiento, hoy)));
      if (tanda.length < 500) break;
    }
    const base = { activo: true, reto, apuntada, participantes: participantes.length, minimo: MINIMO_PARTICIPANTES };
    if (participantes.length < MINIMO_PARTICIPANTES) return NextResponse.json({ ...base, filas: [] });

    const bloqueos = await admin.from('socio_companeras').select('solicitante_id, destinataria_id')
      .eq('studio_id', studioId).eq('estado', 'bloqueada').or(`solicitante_id.eq.${socioId},destinataria_id.eq.${socioId}`);
    if (bloqueos.error) throw bloqueos.error;
    const bloqueadas = new Set(((bloqueos.data ?? []) as { solicitante_id: string; destinataria_id: string }[])
      .map((b) => (b.solicitante_id === socioId ? b.destinataria_id : b.solicitante_id)));

    const mes = hoy.slice(0, 7);
    const corte = new Date(Date.parse(`${mes}-01T00:00:00Z`) - 86_400_000).toISOString();
    const dias = new Map<string, string[]>();
    for (let de = 0; ; de += 500) {
      const { data, error } = await admin.from('reservas').select('id, socio_id, sesiones!inner(inicio)')
        .eq('studio_id', studioId).eq('estado', 'ASISTIDA')
        .gte('sesiones.inicio', corte).order('id').range(de, de + 499);
      if (error) throw error;
      const filas = (data ?? []) as unknown as { socio_id: string; sesiones: { inicio: string } }[];
      for (const r of filas) dias.set(r.socio_id, [...(dias.get(r.socio_id) ?? []), hoyEnEstudio(new Date(r.sesiones.inicio))]);
      if (filas.length < 500) break;
    }

    const filas = clasificar(participantes.filter((p) => !bloqueadas.has(p.id)).map((p) => ({
      id: p.id,
      nombre: `${p.nombre} ${p.apellidos ? `${p.apellidos.trim()[0]}.` : ''}`.trim(),
      semanas: semanasDe(dias.get(p.id) ?? [], mes),
    })), socioId);
    const adornos = await decoracionDe(admin, studioId, filas.map((f) => f.id));
    return NextResponse.json({
      ...base,
      filas: filas.map((f) => ({ puesto: f.puesto, nombre: f.nombre, semanas: f.semanas, yo: f.id === socioId, adorno: adornos.get(f.id) ?? null })),
    });
  } catch (e) {
    return errorInterno('public/ranking:GET', e, 'No se ha podido cargar el ranking.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-ranking', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { studioId?: string; apuntarse?: boolean; mayor?: boolean } | null;
  if (!body?.studioId || typeof body.apuntarse !== 'boolean') return errorPeticion('Faltan datos.');
  const sesion = await sesionDeAlumna(req, body.studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, socioId } = sesion;
  try {
    if (body.apuntarse) {
      if (!(await amigasActivas(admin, body.studioId, socioId))) return errorPeticion('Tu estudio no tiene el ranking activado.', 403);
      const ficha = await admin.from('socios').select('fecha_nacimiento').eq('id', socioId).eq('studio_id', body.studioId).maybeSingle();
      if (ficha.error) throw ficha.error;
      const nacimiento = (ficha.data as { fecha_nacimiento: string | null } | null)?.fecha_nacimiento ?? null;
      if (body.mayor !== true || !puedeSerMayor(nacimiento, hoyEnEstudio())) return errorPeticion('El ranking es solo para mayores de 18 años.', 403);
    }
    const { error } = await admin.from('socios').update({ ranking_desde: body.apuntarse ? new Date().toISOString() : null })
      .eq('id', socioId).eq('studio_id', body.studioId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorInterno('public/ranking:POST', e, 'No se ha podido guardar.');
  }
}
