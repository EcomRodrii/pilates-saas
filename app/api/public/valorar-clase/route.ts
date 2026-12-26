import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { normalizarValoracion, puedeValorarReserva } from '@/lib/valoraciones/reglas';
import { guardarValoracion } from '@/lib/valoraciones/guardar';
import { extrasDeValoracion } from '@/lib/valoraciones/premio-servidor';
import { clasesParaValorar, VENTANA_VALORAR_MS } from '@/lib/valoraciones/pendiente';
import { datosPendiente } from '@/lib/valoraciones/flujo';
import { ajustesDeValoracion } from '@/lib/valoraciones/elegibilidad';
import { descartarPeticion, hayEsquemaSolicitudes, reclamarPeticion, solicitudDeCombinacion } from '@/lib/valoraciones/solicitud';

// Valorar una clase DESDE LA APP de la alumna (la otra puerta es el deep link
// del email, `/api/public/valorar`, con token firmado).
//
// SEGURIDAD: mismo patrón que /api/public/reserva — sesión real (JWT de
// Supabase Auth), y el socioId sale del token verificado, nunca del body.
//
// REGLA: solo se valora una clase a la que se ha ASISTIDO (`reservas.estado`).
// Se decide aquí, no en la pantalla.

export const dynamic = 'force-dynamic';

async function socia(req: NextRequest, studioId: string) {
  const user = await verificarUsuarioSupabase(req);
  if (!user) return null;
  return socioAutenticado(user.userId, studioId);
}

/**
 * ¿Puede valorar esta clase, y qué puso si ya lo hizo?
 *
 * Con `?pendiente=1` (sin `sesionId`): la clase que puede valorar AHORA en Inicio
 * («¿Qué tal la clase?»), o `null`. Va aquí y no en el catálogo de la app porque
 * ese catálogo solo trae clases que aún no han terminado (lib/valoraciones/pendiente.ts).
 */
export async function GET(req: NextRequest) {
  // Las dos ramas (la de una clase y la de `?pendiente=1`, que la app pide en
  // cada Inicio) piden la sesión y varias consultas con service role: con límite,
  // igual que el POST y que el resto de lecturas autenticadas de /api/public.
  const limited = await enforceRateLimit(req, 'public-valorar-clase-leer', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId') ?? '';
  const sesionId = req.nextUrl.searchParams.get('sesionId') ?? '';
  if (studioId && !sesionId && req.nextUrl.searchParams.get('pendiente') === '1') return pendiente(req, studioId);
  if (!studioId || !sesionId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const socioId = await socia(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const [{ data: res }, { data: val }] = await Promise.all([
    admin.from('reservas').select('estado, sesiones(fin)').eq('studio_id', studioId).eq('sesion_id', sesionId).eq('socio_id', socioId)
      .order('creado_en', { ascending: false }).limit(1).maybeSingle(),
    admin.from('valoraciones').select('puntuacion, comentario').eq('studio_id', studioId).eq('sesion_id', sesionId).eq('socio_id', socioId).maybeSingle(),
  ]);
  let puede = puedeValorarReserva(res?.estado, finDe(res));
  let motivo: string | null = puede.ok ? null : puede.motivo;
  // Una valoración por combinación (tipo de clase + profesional): si ya valoró OTRA clase igual, aquí no se ofrece.
  if (puede.ok && !val && await hayEsquemaSolicitudes(admin)) {
    const { data: ses } = await admin.from('sesiones').select('tipo_clase_id, instructor_id').eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
    const previa = ses ? await solicitudDeCombinacion(admin, { studioId, socioId, tipoClaseId: (ses.tipo_clase_id as string | null) ?? null, instructorId: (ses.instructor_id as string | null) ?? null }) : null;
    if (previa?.estado === 'VALORADA') { puede = { ok: false, motivo: 'no-asistida' }; motivo = 'ya-valorada'; }
  }
  return NextResponse.json({
    puedeValorar: puede.ok,
    motivo,
    valoracion: val ? { puntuacion: val.puntuacion, comentario: val.comentario ?? null } : null,
  });
}

/** El fin de la clase de esa reserva (relación a uno: PostgREST la devuelve como objeto). */
function finDe(res: unknown): string | null {
  return (res as { sesiones?: { fin?: string | null } | null } | null)?.sesiones?.fin ?? null;
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-valorar', { max: 30, windowSeconds: 60 });
  if (limited) return limited;

  const body = (await req.json().catch(() => null)) as
    { studioId?: string; sesionId?: string; puntuacion?: number; comentario?: string | null; soloSiNueva?: boolean; accion?: string } | null;
  if (!body?.studioId || !body?.sesionId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  // «Ahora no»: esa combinación no se vuelve a pedir, ni en la app ni por correo.
  if (body.accion === 'descartar') {
    const socioDescarta = await socia(req, body.studioId);
    if (!socioDescarta) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    const adminDescarta = getSupabaseAdmin();
    if (!adminDescarta) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
    try {
      const descartada = await descartarPeticion(adminDescarta, { studioId: body.studioId, socioId: socioDescarta, sesionId: body.sesionId });
      return NextResponse.json({ ok: true, descartada });
    } catch (err) {
      return errorInterno('public/valorar-clase:descartar', err, 'No se ha podido guardar tu respuesta.');
    }
  }
  const v = normalizarValoracion(body.puntuacion, body.comentario);
  if (!v) return NextResponse.json({ error: 'Puntuación no válida' }, { status: 400 });

  const socioId = await socia(req, body.studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const { data: res } = await admin.from('reservas').select('estado, sesiones(fin)')
    .eq('studio_id', body.studioId).eq('sesion_id', body.sesionId).eq('socio_id', socioId)
    .order('creado_en', { ascending: false }).limit(1).maybeSingle();
  const puede = puedeValorarReserva(res?.estado, finDe(res));
  if (!puede.ok) {
    return NextResponse.json({
      error: puede.motivo === 'sin-reserva' ? 'No tienes reserva en esta clase.'
        : puede.motivo === 'sin-terminar' ? 'Podrás valorarla cuando termine la clase.' : 'Solo puedes valorar una clase a la que hayas asistido.',
      motivo: puede.motivo,
    }, { status: 403 });
  }

  try {
    // `soloSiNueva`: el primer toque de «¿Qué tal la clase?» solo CREA. Si ya la
    // había valorado (desde el correo, desde otra pestaña), no pisa su nota ni su
    // comentario: contesta «ya valorada».
    const r = await guardarValoracion(admin, { studioId: body.studioId, sesionId: body.sesionId, socioId, ...v }, { soloSiNueva: body.soloSiNueva === true });
    if (!r.ok) {
      if (r.status === 500) return errorInterno('public/valorar-clase:POST', r.detalle, r.error);
      return NextResponse.json({ error: r.error }, { status: r.status });
    }
    // El premio (si el estudio lo ofrece) y su enlace de reseñas. También con «ya valorada»:
    // es idempotente y devuelve el mismo código (si la primera vez no llegó a verlo).
    const extras = await extrasDeValoracion(admin, body.studioId, socioId, { crear: true });
    return NextResponse.json({ ok: true, actualizada: r.actualizada, yaValorada: r.yaValorada === true, ...extras });
  } catch (err) {
    return errorInterno('public/valorar-clase:POST', err, 'No se ha podido guardar tu valoración.');
  }
}

/**
 * La clase recién terminada (menos de 24 h) a la que ASISTIÓ y que aún no ha
 * valorado. Solo lo suyo: sus reservas, por el `socioId` del JWT. Devuelve lo
 * justo para la tarjeta —qué clase, con quién y cuándo terminó—.
 */
async function pendiente(req: NextRequest, studioId: string) {
  const socioId = await socia(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    // El estudio puede no pedir la valoración dentro de la app. Sin la columna (despliegue antes que la
    // migración) la consulta falla y se sigue pidiendo, como hasta ahora.
    const { data: ajuste } = await admin.from('studios').select('app_pide_valoracion').eq('id', studioId).maybeSingle();
    if (!ajustesDeValoracion(ajuste).pedirEnApp) return NextResponse.json({ pendiente: null });
    const ahora = Date.now();
    // Las clases del estudio que terminaron en las últimas 24 h: una ventana
    // corta, así que son pocas filas pase lo que pase con el historial.
    const { data: sesiones, error: e1 } = await admin.from('sesiones')
      .select('id, fin, tipo_clase_id, instructor_id')
      // Sin instructora no se puede guardar una valoración (`guardarValoracion`
      // la rechaza siempre): no se ofrece lo que luego no se acepta.
      .eq('studio_id', studioId).eq('cancelada', false).not('instructor_id', 'is', null)
      .gte('fin', new Date(ahora - VENTANA_VALORAR_MS).toISOString()).lte('fin', new Date(ahora).toISOString());
    if (e1) throw e1;
    if (!sesiones?.length) return NextResponse.json({ pendiente: null });
    const ids = sesiones.map((x) => x.id as string);

    const { data: reservas, error: e2 } = await admin.from('reservas').select('sesion_id, estado').eq('studio_id', studioId).eq('socio_id', socioId).in('sesion_id', ids);
    if (e2) throw e2;
    const estadoDe = new Map((reservas ?? []).map((r) => [r.sesion_id as string, r.estado as string]));
    const asistidas = new Set((reservas ?? []).filter((r) => puedeValorarReserva(r.estado as string).ok).map((r) => r.sesion_id as string));
    const candidatas = clasesParaValorar(
      sesiones.map((x) => ({ id: x.id as string, fin: x.fin as string })), asistidas, new Set<string>(), ahora,
    );

    // Una sola vez cada combinación (tipo de clase + profesional): la primera que la pide la reclama en la base de
    // datos (el correo o la app, a la vez); aquí solo se enseña la que está PENDIENTE de ESTA clase.
    let elegida: { id: string; fin: string } | null = null;
    // Migración sin aplicar: como antes (la última asistida sin valorar) y sin «Ahora no».
    const conEsquema = await hayEsquemaSolicitudes(admin);
    if (!conEsquema) {
      const { data: hechas, error: e3 } = await admin.from('valoraciones').select('sesion_id').eq('studio_id', studioId).eq('socio_id', socioId).in('sesion_id', ids);
      if (e3) throw e3;
      const valoradas = new Set((hechas ?? []).map((v) => v.sesion_id as string));
      elegida = candidatas.find((x) => !valoradas.has(x.id)) ?? null;
    }
    for (const cand of conEsquema ? candidatas : []) {
      const f = sesiones.find((x) => x.id === cand.id)!;
      const combinacion = { studioId, socioId, tipoClaseId: (f.tipo_clase_id as string | null) ?? null, instructorId: (f.instructor_id as string | null) ?? null };
      const previa = await solicitudDeCombinacion(admin, combinacion);
      if (previa) {
        // La tarjeta proactiva es solo del canal ganador: si la distribuye el correo, la app no insiste
        // (sigue pudiendo valorar a voluntad desde la ficha de la reserva).
        if (previa.estado === 'PENDIENTE' && previa.sesionId === cand.id && previa.canal === 'APP') { elegida = cand; break; }
        continue;
      }
      const r = await reclamarPeticion(admin, { ...combinacion, sesionId: cand.id, estadoReserva: estadoDe.get(cand.id), canal: 'APP' });
      if (r.ganada) { elegida = cand; break; }
    }
    if (!elegida) return NextResponse.json({ pendiente: null });

    const fila = sesiones.find((x) => x.id === elegida.id)!;
    const [{ data: tipo }, { data: instructora }] = await Promise.all([
      fila.tipo_clase_id
        ? admin.from('tipos_clase').select('nombre').eq('id', fila.tipo_clase_id).eq('studio_id', studioId).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from('instructores').select('nombre').eq('id', fila.instructor_id as string).eq('studio_id', studioId).maybeSingle(),
    ]);
    return NextResponse.json({
      pendiente: datosPendiente({
        sesionId: elegida.id, fin: elegida.fin, conEsquema,
        clase: (tipo?.nombre as string | undefined) ?? 'tu clase',
        instructora: (instructora?.nombre as string | undefined) ?? null,
      }),
    });
  } catch (err) {
    return errorInterno('public/valorar-clase:pendiente', err, 'No se ha podido comprobar tu última clase.');
  }
}
