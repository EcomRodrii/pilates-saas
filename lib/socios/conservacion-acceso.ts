// Lo mismo que las políticas de `docs/sql-propuesto/conservacion.sql`, para las rutas que leen con `service_role`
// (que se salta la RLS). APAGADO mientras esa propuesta no sea una migración aplicada: no consulta nada.
import type { SupabaseClient } from '@supabase/supabase-js';

/** Se enciende en código, a la vez que la migración: con la tabla sin crear, consultarla rompería las rutas. */
export const CONSERVACION_ACTIVA = false;

export type TablaConservada =
  | 'facturas' | 'recibos' | 'consentimientos_salud_eventos' | 'aceptaciones_contrato_eventos'
  | 'consentimientos_marketing_eventos' | 'firmas_acuerdos' | 'mandatos_sepa' | 'mandatos_sepa_historial' | 'ventas_pos';

/** Quita lo bloqueado (para todos) y lo fiscal retenido que no le toca a ese rol. Si no puede saberlo, falla. */
export async function filtrarConservacion<T extends { id: string | number }>(
  admin: SupabaseClient, studioId: string, tabla: TablaConservada, filas: T[], rol: string | null,
  activa: boolean = CONSERVACION_ACTIVA,
): Promise<T[]> {
  if (!activa || !filas.length) return filas;
  const ocultas = new Set<string>();
  for (let i = 0; i < filas.length; i += 200) {
    const { data, error } = await admin.from('conservacion_bloqueos').select('fila_id, clase, roles')
      .eq('studio_id', studioId).eq('tabla', tabla).eq('suelto', false).is('anulado_en', null)
      // Una corrección abre el bloqueo hasta una hora; pasada, vuelve.
      .or(`abierto_hasta.is.null,abierto_hasta.lte.${new Date().toISOString()}`)
      .in('fila_id', filas.slice(i, i + 200).map((f) => String(f.id)));
    if (error || !data) throw new Error('No se pudo comprobar la conservación');
    for (const b of data as { fila_id: string; clase: string; roles: string[] }[]) {
      if (b.clase !== 'fiscal' || !rol || !b.roles.includes(rol)) ocultas.add(b.fila_id);
    }
  }
  return filas.filter((f) => !ocultas.has(String(f.id)));
}

/** Para una sola fila que se va a enseñar, imprimir o enviar. Si no puede saberlo, falla. */
export async function conservacionPermite(
  admin: SupabaseClient, studioId: string, tabla: TablaConservada, id: string | number, rol: string | null,
  activa: boolean = CONSERVACION_ACTIVA,
): Promise<boolean> {
  return (await filtrarConservacion(admin, studioId, tabla, [{ id }], rol, activa)).length === 1;
}
