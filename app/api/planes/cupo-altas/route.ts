import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { recuperarPlazasDelEstudio } from '@/lib/opening/cupo';

// «Máximo de altas activas» de una cuota: lo que enseña Membresías → Editar tarifa → Disponibilidad.
//
// ⚠️ Cliente service-role: la RLS NO filtra. Mismo permiso que editar la tarifa (RLS de planes_tarifa:
// puede_mover_dinero) y todo acotado a `studio_id` de la sesión: nunca se ve la tarifa de otro centro.
// Antes de contar suelta las reservas de cobros que ya no pueden completarse (Stripe lo confirma), para que
// «reservadas» no enseñe plazas de un pago abandonado.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const planId = req.nextUrl.searchParams.get('planId');
  if (!planId) return NextResponse.json({ error: 'Falta la tarifa' }, { status: 400 });
  const admin = requireSupabaseAdmin();
  try {
    const { data: plan, error: e1 } = await admin.from('planes_tarifa')
      .select('id, max_altas_activas').eq('id', planId).eq('studio_id', sesion.studioId).maybeSingle();
    if (e1) throw e1;
    if (!plan) return NextResponse.json({ error: 'Tarifa no encontrada' }, { status: 404 });
    if (plan.max_altas_activas == null) return NextResponse.json({ maximo: null });

    await recuperarPlazasDelEstudio(admin, sesion.studioId, [planId]).catch(e => console.error('[cupo-altas] recuperar', e));
    const { data, error } = await admin.rpc('tarifa_altas_ocupacion', { p_plan_id: planId, p_studio_id: sesion.studioId });
    if (error) throw error;
    const f = (data as { maximo: number; vigentes: number; reservadas: number }[] | null)?.[0];
    if (!f) return NextResponse.json({ maximo: null });
    return NextResponse.json({
      maximo: f.maximo, ocupadas: f.vigentes, reservadas: f.reservadas,
      quedan: Math.max(0, f.maximo - f.vigentes - f.reservadas),
    });
  } catch (e) {
    console.error('[cupo-altas]', e);
    return NextResponse.json({ error: 'No se pudo calcular el cupo' }, { status: 500 });
  }
}
