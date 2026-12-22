import { NextRequest, NextResponse } from 'next/server';
import { pasoDeLaSesion, verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { autenticadaHacePoco, hayFactorReciente } from '@/lib/usuarios/reglas';
import { errorDeAcceso } from '@/lib/usuarios/errores';

export const dynamic = 'force-dynamic';

// Transferir la propiedad. Lo más delicado del panel, así que:
//   · el token se valida contra GoTrue (`getUser`): una sesión ya cerrada no sirve;
//   · hay que haber escrito la contraseña (o el código, con verificación en dos pasos) hace
//     menos de 10 minutos;
//   · hay que escribir el nombre del estudio;
//   · quién, a quién y en qué condiciones lo comprueba la función SQL, en una transacción.
export async function POST(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'usuarios-propiedad', { max: 5, windowSeconds: 600 });
  if (limitado) return limitado;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  // `getUser` y no solo la firma: una sesión ya cerrada no puede transferir nada, y hacen
  // falta los factores con su fecha.
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user || user.id !== sesion.userId || await pasoDeLaSesion(token, user) !== 'ok') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { instructorId?: unknown; confirmacion?: unknown } | null;
  const instructorId = typeof body?.instructorId === 'string' ? body.instructorId : null;
  if (!instructorId) return NextResponse.json({ error: 'Falta a quién' }, { status: 400 });

  const conDosPasos = (user.factors ?? []).some(f => f.status === 'verified');
  if (hayFactorReciente(user.factors, Date.now())) {
    return NextResponse.json({
      error: 'Has activado la verificación en dos pasos hace menos de 24 horas. Por seguridad, la propiedad se puede transferir mañana.',
    }, { status: 403 });
  }
  if (!autenticadaHacePoco(amrDelToken(token), Date.now(), conDosPasos)) {
    return NextResponse.json({
      error: conDosPasos
        ? 'Por seguridad, vuelve a iniciar sesión con tu código de verificación y repítelo en los 10 minutos siguientes.'
        : 'Por seguridad, vuelve a iniciar sesión con tu contraseña y repítelo en los 10 minutos siguientes. Si entras con Google, activa antes la verificación en dos pasos en Mi perfil.',
      code: 'REAUTENTICACION',
    }, { status: 403 });
  }

  const { data: estudio, error: errEstudio } = await admin.from('studios').select('nombre').eq('id', sesion.studioId).single();
  if (errEstudio || !estudio) return NextResponse.json({ error: 'No se ha podido comprobar el estudio' }, { status: 500 });
  if (typeof body?.confirmacion !== 'string' || body.confirmacion.trim() !== String(estudio.nombre).trim()) {
    return NextResponse.json({ error: 'El nombre del estudio no coincide.' }, { status: 400 });
  }

  const { error } = await admin.rpc('usuarios_transferir_propiedad', {
    p_studio_id: sesion.studioId,
    p_instructor_id: instructorId,
    p_actor_uid: sesion.userId,
  });
  if (error) {
    const r = errorDeAcceso(error.message);
    if (r.http >= 500) console.error('[usuarios/propiedad]', error);
    return NextResponse.json({ error: r.error }, { status: r.http });
  }
  return NextResponse.json({ ok: true });
}

/** El `amr` del token. Solo se llama con un token que ya ha validado GoTrue. */
function amrDelToken(token: string): unknown {
  try {
    return (JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { amr?: unknown }).amr;
  } catch {
    return null;
  }
}
