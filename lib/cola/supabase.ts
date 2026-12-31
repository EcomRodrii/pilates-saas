// Almacén sobre las funciones de docs/sql-propuesto/cola-tareas.sql (SIN APLICAR:
// solo se usa con COLA_VALORACIONES encendida).
import type { Almacen, Trabajo } from './cola';

type Rpc = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> };

export function almacenSupabase(admin: unknown): Almacen {
  const db = admin as Rpc;
  async function llamar<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  }
  return {
    encolar: (tipo, clave, carga) => llamar('cola_encolar', { p_tipo: tipo, p_clave: clave, p_carga: carga }),
    reclamar: (tipo, concurrencia, plazoS) =>
      llamar<Trabajo | null>('cola_reclamar', { p_tipo: tipo, p_concurrencia: concurrencia, p_plazo_s: plazoS }),
    guardarPaso: (id, ficha, paso, valor, plazoS) =>
      llamar('cola_guardar_paso', { p_id: id, p_ficha: ficha, p_paso: paso, p_valor: valor, p_plazo_s: plazoS }),
    completar: (id, ficha) => llamar('cola_completar', { p_id: id, p_ficha: ficha }),
    soltar: (id, ficha, c) =>
      llamar('cola_soltar', { p_id: id, p_ficha: ficha, p_espera_s: c.esperaS, p_gasta: c.gastaIntento, p_muerto: c.muerto, p_codigo: c.codigo }),
    proximoEnS: () => llamar('cola_proximo_en_s'),
  };
}
