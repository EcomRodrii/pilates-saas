import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { ESTADOS_CLASE_COMPARTIDA } from '@/lib/social-companeras-reglas';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import type { RowReservas, RowSocioCompaneras, RowSocios } from '@/lib/db-types';
import { amigasActivas } from '@/lib/social/amigas-servidor';
import { decoracionDe } from '@/lib/social/decoracion-servidor';
import { nombreEnClase } from '@/lib/student/amigas-reglas';

// "Quién más va a esta clase" — lee `reservas` CONFIRMADA de la sesión,
// excluye a la propia socia, y decide qué nombre enseñar de cada una
// (`nombreEnClase`): ser amiga no basta, manda el interruptor de la otra. Quien
// no sale solo suma al contador. Un bloqueo en cualquier sentido la deja sin
// nombre. Con las amigas apagadas por el estudio no se enseña a nadie.
export async function GET(req: NextRequest, { params }: { params: Promise<{ sesionId: string }> }) {
  const limited = await enforceRateLimit(req, 'public-social-clase', { max: 30, windowSeconds: 60 });
  if (limited) return limited;

  const { searchParams } = new URL(req.url);
  const studioId = searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const socioId = await socioAutenticado(user.userId, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { sesionId } = await params;
  if (!(await amigasActivas(admin, studioId, socioId))) return NextResponse.json({ activo: false, companeras: [], otrasSinNombre: 0 });

  // F-23 (auditoría 20ª pasada): la sesión tiene que ser de ESTE estudio —
  // sin esto, `sesionId` de otro estudio filtraría quién reservó una clase
  // ajena. Y tiene que seguir en pie (`fin` en el futuro): `sesiones.id` es
  // correlativo (`ses-1`, `ses-2`...), así que sin este corte cualquier socia
  // podía recorrer el histórico ENTERO del estudio, clase a clase, y
  // acumular con quién coincidió con `visible_en_clase` cada compañera a lo
  // largo de meses — un perfil de asistencia que nadie consintió al activar
  // "visible en clase" (pensado para "¿quién más va a ESTA clase", no un
  // registro histórico). Se trata igual que "no existe" (mismo 404), para no
  // dar una señal distinta entre "sesión ajena" y "sesión ya pasada".
  const { data: sesion } = await admin
    .from('sesiones')
    .select('id, fin')
    .eq('id', sesionId)
    .eq('studio_id', studioId)
    .maybeSingle();
  if (!sesion || new Date(sesion.fin).getTime() < Date.now()) {
    return errorPeticion('Esa clase no existe en este estudio.', 404);
  }

  const { data: reservasData, error: errorReservas } = await admin
    .from('reservas')
    .select('socio_id')
    .eq('sesion_id', sesionId)
    .in('estado', ESTADOS_CLASE_COMPARTIDA);
  if (errorReservas) {
    return errorInterno('public/social/clase:GET', errorReservas, 'No se ha podido cargar quién va a esta clase.');
  }

  const otrasSocioIds = Array.from(new Set(
    ((reservasData ?? []) as Pick<RowReservas, 'socio_id'>[])
      .map(r => r.socio_id)
      .filter((id): id is string => Boolean(id) && id !== socioId),
  ));

  if (otrasSocioIds.length === 0) {
    return NextResponse.json({ activo: true, companeras: [], otrasSinNombre: 0 });
  }

  const [{ data: sociosData, error: errorSocios }, { data: relacionesData, error: errorRelaciones }] = await Promise.all([
    admin
      .from('socios')
      .select('id, nombre, apellidos, visible_en_clase, amigas_ven_mis_clases, amigas_suspendidas_en, auth_user_id')
      .eq('studio_id', studioId)
      .in('id', otrasSocioIds),
    admin
      .from('socio_companeras')
      .select('*')
      .eq('studio_id', studioId)
      .in('estado', ['aceptada', 'bloqueada'])
      .or(`solicitante_id.eq.${socioId},destinataria_id.eq.${socioId}`),
  ]);
  if (errorSocios) return errorInterno('public/social/clase:GET', errorSocios, 'No se ha podido cargar quién va a esta clase.');
  if (errorRelaciones) return errorInterno('public/social/clase:GET', errorRelaciones, 'No se ha podido cargar quién va a esta clase.');

  const relaciones = (relacionesData ?? []) as RowSocioCompaneras[];
  const conmigo = (estado: string) => new Set(
    relaciones.filter(r => r.estado === estado).map(r => (r.solicitante_id === socioId ? r.destinataria_id : r.solicitante_id)),
  );
  const amigas = conmigo('aceptada');
  const bloqueadas = conmigo('bloqueada');

  const socios = (sociosData ?? []) as (Pick<RowSocios, 'id' | 'nombre' | 'apellidos' | 'visible_en_clase'> & { amigas_ven_mis_clases?: boolean | null; amigas_suspendidas_en?: string | null; auth_user_id?: string | null })[];

  const companeras: Array<{ socioId: string; nombre: string; amiga: boolean }> = [];
  let otrasSinNombre = 0;

  for (const otraId of otrasSocioIds) {
    const socio = socios.find(s => s.id === otraId);
    if (!socio) continue; // fila huérfana (socia borrada), no cuenta ni con nombre ni sin él.
    const visible = nombreEnClase({
      nombre: socio.nombre, apellidos: socio.apellidos,
      amiga: amigas.has(otraId), // Sin cuenta (borrada) cuenta como asistente, pero sin nombre.
      bloqueada: bloqueadas.has(otraId) || Boolean(socio.amigas_suspendidas_en) || !socio.auth_user_id,
      amigasVenMisClases: socio.amigas_ven_mis_clases === true,
      visibleEnClase: socio.visible_en_clase === true,
    });
    if (visible) companeras.push({ socioId: otraId, ...visible });
    else otrasSinNombre += 1;
  }

  // Solo de quien ya sale con nombre.
  const adornos = await decoracionDe(admin, studioId, companeras.map((p) => p.socioId));
  return NextResponse.json({ activo: true, companeras: companeras.map((p) => ({ ...p, adorno: adornos.get(p.socioId) ?? null })), otrasSinNombre });
}
