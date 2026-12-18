import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { acuerdoPendiente } from '@/lib/dpa/reglas';

// ¿Hay un acuerdo de encargo vigente que este estudio aún no ha aceptado? Solo un sí/no para el aviso del panel:
// no devuelve texto, versión ni datos de nadie. Sin versión publicada la respuesta es siempre `pendiente: false`
// (el aviso no aparece). Solo la propietaria puede aceptar el acuerdo, así que para el resto del personal es `false`.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ pendiente: false });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ pendiente: false });

  const v = await admin.from('dpa_versiones').select('hash').order('publicada_en', { ascending: false }).limit(1).maybeSingle();
  if (v.error) return errorInterno('estudio/dpa/estado:version', v.error, 'No se ha podido leer el acuerdo.');
  if (!v.data) return NextResponse.json({ pendiente: false });
  const a = await admin.from('dpa_aceptaciones').select('version_hash').eq('studio_id', sesion.studioId).eq('version_hash', (v.data as { hash: string }).hash).limit(1);
  if (a.error) return errorInterno('estudio/dpa/estado:aceptacion', a.error, 'No se ha podido leer la aceptación.');
  return NextResponse.json({ pendiente: acuerdoPendiente(v.data as { hash: string }, (a.data ?? []) as { version_hash: string }[]) });
}
