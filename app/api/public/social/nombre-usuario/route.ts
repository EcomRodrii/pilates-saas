import { NextRequest, NextResponse } from 'next/server';
import { sesionDeAlumna, nombreUsuarioDe } from '@/lib/social/amigas-servidor';
import { normalizarNombreUsuario } from '@/lib/social/nombre-usuario';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'nombre-usuario-get', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = req.nextUrl.searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, userId } = sesion;
  if (!(await nombreUsuarioDe(admin, userId))) return errorPeticion('No se ha podido cargar tu usuario.', 503);
  const { data, error } = await admin.from('nombres_usuario').select('nombre, elegido, cambios, estado').eq('auth_user_id', userId).single();
  if (error?.code === '42703' || error?.code === 'PGRST204') {
    // Despliegue desacompasado: perfil legible, edición cerrada hasta aplicar la migración.
    const legado = await admin.from('nombres_usuario').select('nombre').eq('auth_user_id', userId).single();
    if (legado.error) return errorInterno('nombre-usuario:get-legado', legado.error, 'No se ha podido cargar tu usuario.');
    return NextResponse.json({ nombre: legado.data.nombre, edicionDisponible: false }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (error) return errorInterno('nombre-usuario:get', error, 'No se ha podido cargar tu usuario.');
  let cambioGratuito = data.estado === 'pending_review';
  if (data.estado === 'exception') {
    const revision = await admin.from('nombres_usuario_revision').select('cambio_gratuito').eq('auth_user_id', userId).maybeSingle();
    if (revision.error) return errorInterno('nombre-usuario:revision', revision.error, 'No se ha podido cargar tu usuario.');
    cambioGratuito = revision.data?.cambio_gratuito === true;
  }
  return NextResponse.json({ ...data, cambioGratuito, edicionDisponible: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'nombre-usuario', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const b = await req.json().catch(() => null) as { studioId?: string; nombre?: unknown } | null;
  if (!b?.studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, b.studioId);
  if (sesion.fallo) return sesion.fallo;
  const nombre = typeof b.nombre === 'string' ? normalizarNombreUsuario(b.nombre) : null;
  if (!nombre) return errorPeticion('Usa de 3 a 20 caracteres: letras a-z y números 0-9, sin espacios.');
  const { admin, userId } = sesion;
  if (!(await nombreUsuarioDe(admin, userId))) return errorPeticion('No se ha podido cargar tu usuario.', 503);
  // El trigger serializa cambios concurrentes y calcula el contador: el cliente no lo decide.
  const { data, error } = await admin.rpc('cambiar_nombre_usuario', { p_auth_user_id: userId, p_nombre: nombre }).single();
  if (error?.code === 'PGRST202' || error?.code === '42883') return errorPeticion('La edición de usuario no está disponible temporalmente. Inténtalo más tarde.', 503);
  if (error?.code === 'P0001' && error.message === 'USERNAME_POLICY_DENIED') return errorPeticion('Elige otro nombre de usuario.');
  if (error?.code === '23505') return errorPeticion('Ese nombre de usuario ya está ocupado.', 409);
  if (error?.code === 'P0001' && error.message === 'USERNAME_CHANGE_LIMIT') return errorPeticion('Ya has usado tus dos cambios de nombre de usuario.', 409);
  if (error?.code === '23514') return errorPeticion('Usa de 3 a 20 caracteres: letras a-z y números 0-9, sin espacios.');
  if (error) return errorInterno('nombre-usuario:post', error, 'No se ha podido guardar tu usuario.');
  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}
