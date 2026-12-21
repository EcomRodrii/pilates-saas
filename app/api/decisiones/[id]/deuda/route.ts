import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { dbGetRecomendacion } from '@/lib/decision/db';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { deudasVigentesDeSocias } from '@/lib/decision/deuda-vigente';
import { esDeudaPorComprobar } from '@/lib/decision/mensajes-socia';

// GET /api/decisiones/[id]/deuda — lo que debe AHORA la clienta de un
// recordatorio de deuda. Lo pide el Centro de Control al pulsar «WhatsApp»,
// justo antes de redactar el mensaje: si ha pagado desde que se cargó el panel,
// el chat se abre sin texto (`enlaceWhatsAppDeDeudaAlPulsar`). Recomendación y
// recibos, acotados al estudio de la sesión: la de otro estudio responde 404,
// igual que una que no existe. Mismo rol y misma puerta del plan que el resto
// del Centro de Control. Solo lee: no escribe ni envía nada.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const sinPlan = await bloqueoPorPlan(sesion.studioId);
  if (sinPlan) return sinPlan;

  const { id } = await params;
  const r = await dbGetRecomendacion(id, sesion.studioId);
  if (r === undefined) return NextResponse.json({ error: 'No se ha podido leer. Vuelve a intentarlo.' }, { status: 500 });
  if (r === null) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  if (!r.socioId || !esDeudaPorComprobar(r.tipo, r.datosUsados)) {
    return NextResponse.json({ error: 'No es un recordatorio de deuda' }, { status: 400 });
  }
  const deudas = await deudasVigentesDeSocias(sesion.studioId, [r.socioId]);
  if (!deudas) return NextResponse.json({ error: 'No se ha podido leer. Vuelve a intentarlo.' }, { status: 500 });
  return NextResponse.json({ deudaVigente: deudas.get(r.socioId) ?? 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
