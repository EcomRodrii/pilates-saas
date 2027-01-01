import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeVerDatosPrivadosSocia } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { normalizarDireccionSocia, normalizarNifSocia } from '@/lib/socios/datos-privados';

// Guardar los datos fiscales (NIF y domicilio) de una clienta desde el panel.
//
// Es un dato privado (M1, auditoría RGPD): `authenticated` ya no tiene UPDATE
// sobre esa columna (migr 20260914190000), así que la ficha no puede escribirlo
// con la sesión del navegador. Lo escribe esta ruta, con service-role, después
// de comprobar aquí el mismo permiso que decide quién lo VE
// (`puedeVerDatosPrivadosSocia`: PROPIETARIO y RECEPCION) y siempre acotado al
// estudio de la sesión — el `socioId` de la URL no basta por sí solo.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeVerDatosPrivadosSocia(sesion.rol)) {
    return NextResponse.json({ error: 'Solo el propietario o recepción pueden cambiar los datos fiscales de un cliente.' }, { status: 403 });
  }
  const limited = await enforceRateLimit(req, 'socios-nif', { max: 60, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;

  const { id: socioId } = await params;
  const body = (await req.json().catch(() => null)) as { nif?: unknown; direccion?: unknown } | null;
  if (!body || !('nif' in body || 'direccion' in body)) return NextResponse.json({ error: 'Falta el dato.' }, { status: 400 });
  // Solo se escribe lo que llega: mandar uno no borra el otro.
  const cambios: { nif?: string | null; direccion?: string | null } = {};
  if ('nif' in body) {
    const nif = normalizarNifSocia(body.nif);
    if (nif === undefined) return NextResponse.json({ error: 'El NIF no es válido.' }, { status: 400 });
    cambios.nif = nif;
  }
  if ('direccion' in body) {
    const direccion = normalizarDireccionSocia(body.direccion);
    if (direccion === undefined) return NextResponse.json({ error: 'La dirección no es válida.' }, { status: 400 });
    cambios.direccion = direccion;
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 500 });

  try {
    const { data, error } = await admin.from('socios')
      .update(cambios)
      .eq('id', socioId)
      .eq('studio_id', sesion.studioId)
      .is('borrado_en', null)
      .select('id');
    if (error) return errorInterno('socios/nif:PUT', error, 'No se han podido guardar los datos fiscales.');
    if (!data?.length) return NextResponse.json({ error: 'No encontramos a ese cliente.' }, { status: 404 });
    return NextResponse.json({ ok: true, ...cambios });
  } catch (e) {
    return errorInterno('socios/nif:PUT', e, 'No se han podido guardar los datos fiscales.');
  }
}
