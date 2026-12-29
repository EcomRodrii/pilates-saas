import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { membresiasDe, type MembresiaGestion } from '@/lib/gestion/membresias-reglas';
import { paginarTodo } from '@/lib/paginar-todo';
import type { SuscripcionParaCifras } from '@/lib/planes/cifras-paquetes';
import { hidratarTiposDePlanes, mapPlanTarifa } from '@/lib/supabase-data';
import { hoyEnEstudio } from '@/lib/utils';

// Tentare Manager: el catálogo de tarifas del estudio y cuántos clientes tienen cada una. SOLO lectura.
//
// Corre con service-role y la sede sale SIEMPRE de la sesión verificada en la ruta: cada consulta va acotada a
// `studio_id`. De los clientes solo sale cuántos son. Si una lectura falla se lanza: un catálogo a medias engaña.

export async function membresiasDelEstudio(studioId: string): Promise<MembresiaGestion[]> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');
  const [planes, tipos, suscripciones, estudio] = await Promise.all([
    admin.from('planes_tarifa').select('*').eq('studio_id', studioId).is('archivado_en', null),
    admin.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).order('nombre'),
    paginarTodo<{ plan_id: string; socio_id: string; estado: string; fecha_inicio: string; fecha_fin: string | null }>((a, b) => admin
      .from('suscripciones').select('plan_id, socio_id, estado, fecha_inicio, fecha_fin')
      .eq('studio_id', studioId).eq('estado', 'ACTIVA').order('id').range(a, b)),
    admin.from('studios').select('bonos_combinados_venta_abierta').eq('id', studioId).single(),
  ]);
  if (planes.error) throw new Error(`planes: ${planes.error.message}`);
  if (tipos.error) throw new Error(`tipos de clase: ${tipos.error.message}`);
  if (suscripciones.error) throw new Error(`suscripciones: ${suscripciones.error.message}`);
  if (estudio.error) throw new Error(`estudio: ${estudio.error.message}`);
  const conTipos = await hidratarTiposDePlanes(admin as never, studioId, planes.data.map(mapPlanTarifa), { estricto: true });
  return membresiasDe(conTipos, suscripciones.data.map((s): SuscripcionParaCifras => ({
    planId: s.plan_id, socioId: s.socio_id, estado: s.estado, fechaInicio: s.fecha_inicio, fechaFin: s.fecha_fin,
  })), tipos.data, hoyEnEstudio(), estudio.data.bonos_combinados_venta_abierta);
}
