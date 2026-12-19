import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { registrarFirmaEnRecepcion } from '@/lib/db/firma-acuerdos-admin';

export const dynamic = 'force-dynamic';

// Firma EN RECEPCIÓN: la clienta firma con el dedo en el dispositivo del estudio y el equipo la registra. Queda
// marcada como `origen = 'recepcion'` con la cuenta que la registró (otra prueba que la firma desde su móvil).
// La clienta sale de la URL cruzada con el estudio de la sesión; el cuerpo solo trae qué documento, qué texto vio
// (hash) y el trazo. El servidor fija la fecha y la huella de IP / user-agent.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) {
    return NextResponse.json({ error: 'No tienes permiso para registrar firmas de una clienta.' }, { status: 403 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const { id } = await params;
  const cuerpo = (await req.json().catch(() => null)) as { plantillaId?: unknown; hashVisto?: unknown; trazo?: unknown } | null;
  if (!cuerpo || typeof cuerpo !== 'object') return NextResponse.json({ error: 'Petición no válida.' }, { status: 400 });
  const plantillaId = typeof cuerpo.plantillaId === 'string' && cuerpo.plantillaId ? cuerpo.plantillaId : null;

  try {
    const { data: socio, error } = await admin.from('socios').select('id')
      .eq('id', id).eq('studio_id', sesion.studioId).maybeSingle();
    if (error) throw error;
    if (!socio) return NextResponse.json({ error: 'Clienta no encontrada' }, { status: 404 });
    const r = await registrarFirmaEnRecepcion(admin, req, {
      studioId: sesion.studioId, socioId: id, plantillaId, trazo: cuerpo.trazo, hashVisto: cuerpo.hashVisto, actorUid: sesion.userId,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return errorInterno('socios/acuerdos/firmar:POST', err, 'No se ha podido guardar la firma.');
  }
}
