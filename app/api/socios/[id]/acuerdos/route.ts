import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { acuerdosDeSocia } from '@/lib/db/firma-acuerdos-admin';

export const dynamic = 'force-dynamic';

// «Acuerdos» de la ficha de la clienta (fase 3): qué documentos tiene firmados y cuáles le faltan. Solo lectura.
// Mismo gate que el resto de la ficha (`puedeGestionarClientas`): recepción necesita saber qué le falta a quien
// tiene delante. Devuelve el texto de cada documento (es del estudio) para poder leerlo y firmarlo en recepción, pero no el trazo ni la huella de IP: eso sigue solo en «Firmas recibidas» (propietaria).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) {
    return NextResponse.json({ error: 'No tienes permiso para ver los acuerdos de una clienta.' }, { status: 403 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const { id } = await params;
  try {
    const { data: socio, error } = await admin.from('socios').select('id')
      .eq('id', id).eq('studio_id', sesion.studioId).maybeSingle();
    if (error) throw error;
    if (!socio) return NextResponse.json({ error: 'Clienta no encontrada' }, { status: 404 });
    return NextResponse.json({ acuerdos: await acuerdosDeSocia(admin, sesion.studioId, id) });
  } catch (err) {
    return errorInterno('socios/acuerdos:GET', err, 'No se han podido cargar los acuerdos.');
  }
}
