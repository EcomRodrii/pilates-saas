// Entregas de renovación pendientes: recibos ya cobrados cuya entrega no pudo
// decidirse (error de la base, la cuota cambiando a la vez, una excepción).
//
// Un recibo COBRADO no tiene ningún reintento programado de su entrega: el webhook
// repetido y el conciliador de Stripe responden «ya estaba» (como mucho, la
// reparación de efectos de `confirmarCobroExitoso` vuelve a pasar si coincide).
// Por eso la entrega que quedó a medias se marca en el recibo
// (`entrega_pendiente_desde`, migr 20261221150000) y la recoge esto, desde el
// conciliador horario.
//
// Reintentarla es seguro porque las dos entregas son idempotentes POR RECIBO:
// el bono con `renovar_bono_idempotente`, la mensual con
// `extender_cuota_por_recibo` (extensión + snapshot en una transacción), y los
// créditos con `sincronizar_creditos_renovacion` (bloqueo y `ref_id` del recibo).
import { reevaluarPorRecibo } from '../lista-espera/reevaluar-sin-romper.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { aplicarRenovacionServidor, type ResultadoRenovacion } from './renovacion-server.ts';

/** Cuántas por pasada: una avería masiva no puede alargar el conciliador sin fin. */
export const LOTE_ENTREGAS_PENDIENTES = 50;
/** A partir de aquí una entrega pendiente ya no es un fallo pasajero: hay que mirarla. */
export const HORAS_AVISO_ENTREGA_PENDIENTE = 24;

export interface ResultadoReparacion {
  revisadas: number;
  entregadas: number;
  /** Decididas sin entrega (no aplicaba, o el dinero ya no está). */
  cerradas: number;
  /** Siguen sin poder decidirse; se reintentan en la siguiente pasada. */
  siguenPendientes: number;
  /** Pendientes desde hace más de `HORAS_AVISO_ENTREGA_PENDIENTE`. */
  atascadas: string[];
  /** Decididas sin entregar por un fallo (cuota borrada, bono que la base no recarga): hay que mirarlas a mano. */
  fallidas: string[];
  /** Ya estaban decididas por otra vía (otra pasada, el webhook): no se entregó nada en esta. */
  yaDecididas: number;
  errorLectura?: string;
}

interface Dependencias {
  renovar: (admin: SupabaseClient, p: { studioId: string; reciboId: string }) => Promise<ResultadoRenovacion>;
  ahora: () => Date;
}

const DEPENDENCIAS: Dependencias = { renovar: aplicarRenovacionServidor, ahora: () => new Date() };

/** Quita la marca solo si sigue siendo la que se leyó: una marca nueva no se pierde. */
async function quitarMarca(admin: SupabaseClient, r: FilaPendiente): Promise<boolean> {
  const { error } = await admin.from('recibos').update({ entrega_pendiente_desde: null })
    .eq('id', r.id).eq('studio_id', r.studio_id).eq('entrega_pendiente_desde', r.entrega_pendiente_desde);
  return !error;
}

interface FilaPendiente { id: string; studio_id: string; estado: string; entrega_pendiente_desde: string }

export async function repararEntregasPendientes(
  admin: SupabaseClient,
  deps: Partial<Dependencias> = {},
  /** Solo las de un estudio (pruebas y reparaciones puntuales). */
  opciones: { studioId?: string } = {},
): Promise<ResultadoReparacion> {
  const d = { ...DEPENDENCIAS, ...deps };
  const out: ResultadoReparacion = { revisadas: 0, entregadas: 0, cerradas: 0, siguenPendientes: 0, atascadas: [], fallidas: [], yaDecididas: 0 };

  // Mitad las más antiguas y mitad las más recientes: unas pocas atascadas para
  // siempre no pueden tapar las nuevas (cabeza de cola).
  const consulta = (ascendente: boolean) => {
    let q = admin.from('recibos')
      .select('id, studio_id, estado, entrega_pendiente_desde')
      .not('entrega_pendiente_desde', 'is', null);
    if (opciones.studioId) q = q.eq('studio_id', opciones.studioId);
    return q.order('entrega_pendiente_desde', { ascending: ascendente }).limit(LOTE_ENTREGAS_PENDIENTES / 2);
  };
  const [viejas, nuevas] = await Promise.all([consulta(true), consulta(false)]);
  const error = viejas.error ?? nuevas.error;
  if (error) return { ...out, errorLectura: error.message };
  const vistas = new Set<string>();
  const data = [...(viejas.data ?? []), ...(nuevas.data ?? [])].filter(f => {
    const clave = `${(f as FilaPendiente).studio_id}|${(f as FilaPendiente).id}`;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });

  const limite = d.ahora().getTime() - HORAS_AVISO_ENTREGA_PENDIENTE * 3_600_000;
  for (const fila of (data ?? []) as FilaPendiente[]) {
    out.revisadas++;
    // El dinero ya no está (devuelto, anulado): no hay nada que entregar. Las
    // devoluciones revierten los créditos por su cuenta.
    if (fila.estado !== 'COBRADO') {
      if (await quitarMarca(admin, fila)) out.cerradas++;
      continue;
    }
    const r = await d.renovar(admin, { studioId: fila.studio_id, reciboId: fila.id });
    if (r.pendiente) {
      out.siguenPendientes++;
      if (new Date(fila.entrega_pendiente_desde).getTime() < limite) out.atascadas.push(fila.id);
      continue;
    }
    // Decidida: la mensual ya limpió la marca en su transacción; las demás se limpian aquí.
    await quitarMarca(admin, fila);
    if (r.fallo) out.fallidas.push(fila.id);
    else if (r.yaDecidida) out.yaDecididas++;
    else if (r.aplicada) {
      out.entregadas++;
      await reevaluarPorRecibo(admin, fila.studio_id, fila.id);
    }
    else out.cerradas++;
  }
  return out;
}
