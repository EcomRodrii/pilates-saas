import { NextRequest, NextResponse } from 'next/server';
import { sesionDeAlumna, nombreUsuarioDe } from '@/lib/social/amigas-servidor';
import { normalizarBusqueda } from '@/lib/social/nombre-usuario';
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
  const { data, error } = await admin.from('nombres_usuario').select('nombre, elegido, cambios').eq('auth_user_id', userId).single();
  if (error) return errorInterno('nombre-usuario:get', error, 'No se ha podido cargar tu usuario.');
  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'nombre-usuario', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const b = await req.json().catch(() => null) as { studioId?: string; nombre?: unknown } | null;
  if (!b?.studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, b.studioId);
  if (sesion.fallo) return sesion.fallo;
  const nombre = typeof b.nombre === 'string' ? normalizarBusqueda(b.nombre.normalize('NFC')) : null;
  if (!nombre) return errorPeticion('Usa entre 3 y 30 letras o números, sin espacios.');
  const { admin, userId } = sesion;
  if (!(await nombreUsuarioDe(admin, userId))) return errorPeticion('No se ha podido cargar tu usuario.', 503);
  // El trigger serializa cambios concurrentes y calcula el contador: el cliente no lo decide.
  const { data, error } = await admin.from('nombres_usuario').update({ nombre }).eq('auth_user_id', userId).select('nombre, elegido, cambios').single();
  if (error?.code === '23505') return errorPeticion('Ese nombre de usuario ya está ocupado.', 409);
  if (error?.code === 'P0001' && error.message === 'USERNAME_CHANGE_LIMIT') return errorPeticion('Ya has usado tus dos cambios de nombre de usuario.', 409);
  if (error?.code === '23514') return errorPeticion('Usa entre 3 y 30 letras o números, sin espacios.');
  if (error) return errorInterno('nombre-usuario:post', error, 'No se ha podido guardar tu usuario.');
  return NextResponse.json(data);
}
