// Lo retenido tras una supresión tampoco sale por los eventos (webhooks y `/v1/eventos`): ni al procesarlo ni si el
// evento se guardó ANTES de segregar. Una clave de API no tiene rol fiscal. APAGADO como el resto de la conservación.
import type { SupabaseClient } from '@supabase/supabase-js';
import { CONSERVACION_ACTIVA, filtrarConservacion, type TablaConservada } from '@/lib/socios/conservacion-acceso';

export interface EventoRevisable { id: string; studio_id: string; recurso: string; recurso_id: string; datos?: unknown }

/** Las filas protegidas de las que habla un evento. Una devolución habla de su recibo o de su venta. */
function filasDe(e: EventoRevisable): [TablaConservada, string][] {
  if (e.recurso === 'recibo') return [['recibos', e.recurso_id]];
  if (e.recurso === 'factura') return [['facturas', e.recurso_id]];
  if (e.recurso === 'venta') return [['ventas_pos', e.recurso_id]];
  if (e.recurso !== 'devolucion') return [];
  const d = (e.datos ?? {}) as { reciboId?: unknown; ventaId?: unknown };
  const filas: [TablaConservada, string][] = [];
  if (typeof d.reciboId === 'string') filas.push(['recibos', d.reciboId]);
  if (typeof d.ventaId === 'string') filas.push(['ventas_pos', d.ventaId]);
  return filas;
}

/** Los ids de los eventos que no pueden salir. Si no puede saberlo, falla (y la entrega se reintenta). */
export async function eventosRetenidos(
  admin: SupabaseClient, eventos: EventoRevisable[], activa: boolean = CONSERVACION_ACTIVA,
): Promise<Set<string>> {
  const retenidos = new Set<string>();
  if (!activa) return retenidos;
  const grupos = new Map<string, { studioId: string; tabla: TablaConservada; filas: Map<string, string[]> }>();
  for (const e of eventos) {
    for (const [tabla, fila] of filasDe(e)) {
      const clave = `${e.studio_id} ${tabla}`;
      const g = grupos.get(clave) ?? { studioId: e.studio_id, tabla, filas: new Map<string, string[]>() };
      g.filas.set(fila, [...(g.filas.get(fila) ?? []), e.id]);
      grupos.set(clave, g);
    }
  }
  for (const g of grupos.values()) {
    const visibles = new Set((await filtrarConservacion(admin, g.studioId, g.tabla, [...g.filas.keys()].map((id) => ({ id })), null, activa)).map((f) => f.id));
    for (const [fila, ids] of g.filas) if (!visibles.has(fila)) for (const id of ids) retenidos.add(id);
  }
  return retenidos;
}
