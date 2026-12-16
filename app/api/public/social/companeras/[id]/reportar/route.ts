import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { registrarDenuncia } from '@/lib/moderacion/denuncias-servidor';
import { TEXTO_GRACIAS_DENUNCIA } from '@/lib/moderacion/denuncias';
import type { RowSocioCompaneras } from '@/lib/db-types';

// Reportar a la otra persona de una relación de «Amigas» (App Store 1.2), y
// bloquearla en el mismo gesto. Quién reporta sale de la sesión y a quién, de la
// fila: nunca del body. Vale aunque el estudio haya apagado Amigas.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await enforceRateLimit(req, 'public-social-companeras-reportar', { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: unknown; detalle?: unknown } | null;
  const studioId = typeof body?.studioId === 'string' ? body.studioId : '';
  if (!studioId) return errorPeticion('Falta el estudio.');
  const detalle = typeof body?.detalle === 'string' ? body.detalle : null;

  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, socioId, userId } = sesion;
  const fallo = (e: unknown) => errorInterno('public/social/companeras/reportar:POST', e, 'No se ha podido enviar. Inténtalo otra vez.');

  const { id } = await params;
  const { data: fila, error: eFila } = await admin.from('socio_companeras').select('*')
    .eq('id', id).eq('studio_id', studioId).maybeSingle();
  if (eFila) return fallo(eFila);
  const relacion = fila as RowSocioCompaneras | null;
  if (!relacion || (relacion.solicitante_id !== socioId && relacion.destinataria_id !== socioId)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }
  const otraId = relacion.solicitante_id === socioId ? relacion.destinataria_id : relacion.solicitante_id;

  const { data: otra, error: eOtra } = await admin.from('socios').select('auth_user_id')
    .eq('id', otraId).eq('studio_id', studioId).maybeSingle();
  if (eOtra) return fallo(eOtra);
  if (!otra) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });

  try {
    // Primero la denuncia: si el bloqueo fallara, al reintentar no se duplica.
    await registrarDenuncia(admin, {
      studioId, ambito: 'AMIGAS', motivo: 'DENUNCIA', sociaDenunciadaId: otraId,
      autorAuthUserId: (otra as { auth_user_id: string | null }).auth_user_id,
      denuncianteAuthUserId: userId, socioId, detalle,
    });
  } catch (e) {
    return fallo(e);
  }

  // Un bloqueo que ya puso la otra parte se deja como está.
  const { error } = await admin.from('socio_companeras')
    .update({ estado: 'bloqueada', bloqueada_por: socioId, resuelto_en: new Date().toISOString() })
    .eq('id', id).eq('studio_id', studioId).neq('estado', 'bloqueada');
  if (error) return fallo(error);

  return NextResponse.json({ ok: true, mensaje: TEXTO_GRACIAS_DENUNCIA });
}
