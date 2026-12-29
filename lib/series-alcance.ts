// «Esta y las siguientes»: la base decide qué clases cambia (todas las de la serie desde la de partida, canceladas
// incluidas: `editar_serie_desde`), y el panel enseña las que tiene cargadas, que pueden ser menos (una página que no
// llegó, clases creadas después de abrirlo). Antes de escribir se comparan los dos conjuntos; si no son el mismo, no se toca.

import { paginarTodo } from './paginar-todo.ts';

type Fila = { id: string; serie_id: string | null; inicio: string };
type Respuesta<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
export interface LectorDeSesiones {
  /** La clase de partida, tal como está en la base. */
  origen(sesionId: string): Respuesta<Fila>;
  /** Una página de las clases de la serie desde ese inicio, con orden estable. */
  pagina(serieId: string, desdeInicio: string, desde: number, hasta: number): Respuesta<{ id: string }[]>;
}

const clases = (n: number) => `${n} ${n === 1 ? 'clase' : 'clases'}`;
export const SIN_COMPROBAR_ALCANCE = 'No hemos podido comprobar qué clases cambiarían. No se ha cambiado nada: inténtalo otra vez.';

export async function comprobarAlcanceSerie(
  lector: LectorDeSesiones, sesionId: string, confirmadas: readonly string[],
): Promise<{ ok: true } | { ok: false; error: string; enLaBase?: number }> {
  const { data: origen, error } = await lector.origen(sesionId);
  if (error || !origen) return { ok: false, error: SIN_COMPROBAR_ALCANCE };
  let ids = [origen.id];
  if (origen.serie_id) {
    const serie = origen.serie_id;
    const leidas = await paginarTodo<{ id: string }>((a, b) => lector.pagina(serie, origen.inicio, a, b));
    if (leidas.error) return { ok: false, error: SIN_COMPROBAR_ALCANCE };
    ids = leidas.data.map((f) => f.id);
  }
  const base = new Set(ids);
  const vistas = new Set(confirmadas);
  if (base.size === vistas.size && ids.every((id) => vistas.has(id))) return { ok: true };
  const detalle = base.size === vistas.size
    ? `no son las mismas ${clases(base.size)} que aquí`
    : `hay ${clases(base.size)} desde esa fecha y aquí salían ${vistas.size}`;
  return { ok: false, enLaBase: base.size, error: `No se ha cambiado nada: en la serie ${detalle}. Estamos recargando; vuelve a revisarlo antes de guardar.` };
}
