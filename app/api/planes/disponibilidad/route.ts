import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { disponibilidadDeTarifa } from '@/lib/cuotas/espera';
import { errorInterno } from '@/lib/errores-servidor';

export const dynamic = 'force-dynamic';

// Membresías → tarifa → Disponibilidad: por qué está (o no) completa, la lista de espera y la oferta real del calendario por
// actividad en cada periodo (la cuenta que decide: se puede comprobar a mano).
// SOLO LECTURA, de verdad: abrir o refrescar Membresías no escribe en la base ni toca Stripe. Aquí NO se recuperan plazas
// caducadas (eso puede expirar sesiones o cancelar intentos de cobro en Stripe): lo hace el barrido horario autorizado
// (`recuperarPlazasDeCuotas`, cron `notif-trial`) y el TPV antes de reservar. Hasta entonces una reserva vencida sigue
// contando como ocupada, que es el lado seguro: nunca enseña más plazas de las que hay.
// ⚠️ Cliente service-role: acotado a `studio_id` de la sesión; mismo permiso que editar la tarifa.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const planId = req.nextUrl.searchParams.get('planId');
  if (!planId) return NextResponse.json({ error: 'Falta la tarifa' }, { status: 400 });
  const admin = requireSupabaseAdmin();
  try {
    const d = await disponibilidadDeTarifa(admin, sesion.studioId, planId);
    if (!d.existe) return NextResponse.json({ error: 'Tarifa no encontrada' }, { status: 404 });

    const { data: ventanas } = await admin.rpc('capacidad_ventanas_de_alta', { p_studio_id: sesion.studioId });
    const periodos = [] as { n: number; desde: string; hasta: string; actividades: unknown[] }[];
    if (d.capacidad.controlada) {
      for (const w of (ventanas ?? []) as { n: number; desde: string; hasta: string }[]) {
        const { data: filas, error } = await admin.rpc('capacidad_ventana', {
          p_studio_id: sesion.studioId, p_desde: w.desde, p_hasta: w.hasta, p_plan_extra: null,
        });
        if (error) throw error;
        periodos.push({ ...w, actividades: filas ?? [] });
      }
    }
    const { data: espera, error: e2 } = await admin.from('tarifa_espera')
      .select('id, socio_id, estado, creada_en, oferta_expira_en, avisada_en, sin_cobro_automatico, socios(nombre, apellidos)')
      .eq('studio_id', sesion.studioId).eq('plan_id', planId).in('estado', ['ESPERANDO', 'OFRECIDA']).order('creada_en');
    if (e2) throw e2;
    return NextResponse.json({ ...d, periodos, espera: espera ?? [] });
  } catch (e) {
    return errorInterno('planes/disponibilidad', e);
  }
}
