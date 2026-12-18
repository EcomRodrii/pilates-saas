import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { avisoAcuerdoPendiente } from '@/lib/dpa/aviso';

// Solo un sí/no para el AVISO del panel: no devuelve texto, versión ni datos de nadie, y NO limita el acceso al
// acuerdo (eso lo decide `/api/estudio/dpa`). El aviso se enseña a la titular de un estudio que paga y aún no ha
// aceptado la versión vigente; sin versión publicada es siempre `pendiente: false`. Ver `lib/dpa/aviso.ts`.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ pendiente: false });

  try {
    const pendiente = await avisoAcuerdoPendiente(sesion.rol, {
      estudio: async () => {
        const r = await admin.from('studios').select('subscription_status, subscription_id').eq('id', sesion.studioId).maybeSingle();
        if (r.error) throw r.error;
        return r.data as { subscription_status: string | null; subscription_id: string | null } | null;
      },
      versionVigente: async () => {
        const r = await admin.from('dpa_versiones').select('hash').order('publicada_en', { ascending: false }).limit(1).maybeSingle();
        if (r.error) throw r.error;
        return (r.data as { hash: string } | null) ?? null;
      },
      aceptadas: async (hash) => {
        const r = await admin.from('dpa_aceptaciones').select('version_hash').eq('studio_id', sesion.studioId).eq('version_hash', hash).limit(1);
        if (r.error) throw r.error;
        return (r.data ?? []) as { version_hash: string }[];
      },
    });
    return NextResponse.json({ pendiente });
  } catch (e) {
    return errorInterno('estudio/dpa/estado', e, 'No se ha podido comprobar el acuerdo.');
  }
}
