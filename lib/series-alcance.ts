// «Esta y las siguientes»: en la base la serie puede tener más clases y reservas que las que el panel tiene cargadas (una
// página que no llegó, clases creadas o reservas hechas después de abrirlo). Antes de editar o cancelar se comparan los ids
// de la base con los que se confirmaron; si no son los mismos, no se toca nada ni se avisa a nadie.
// Es una comprobación previa, no una garantía atómica: entre leer y escribir queda un hueco.

import { paginarTodo } from './paginar-todo.ts';

export type FilaDeSerie = { id: string; inicio: string; cancelada: boolean | null };
type Respuesta<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
export interface LectorDeSesiones {
  /** La clase de partida, tal como está en la base. */
  origen(sesionId: string): Respuesta<{ id: string; serie_id: string | null; inicio: string }>;
  /** Una página de las clases de la serie desde ese inicio, con orden estable. */
  pagina(serieId: string, desdeInicio: string, desde: number, hasta: number): Respuesta<FilaDeSerie[]>;
}
/** Una página de las reservas con plaza (confirmada o asistida) de esas clases, con orden estable. */
export type LectorDeReservas = (sesionIds: string[], desde: number, hasta: number) => Respuesta<{ id: string }[]>;

export type Alcance = { ok: true } | { ok: false; error: string; enLaBase?: number };
export type Accion = 'cambiado' | 'cancelado';

export const SIN_COMPROBAR_ALCANCE = 'No hemos podido comprobar qué clases se verían afectadas. No se ha cambiado nada: inténtalo otra vez.';
const RECARGA = 'Estamos recargando; revísalo antes de confirmar otra vez.';
const clases = (n: number) => `${n} ${n === 1 ? 'clase' : 'clases'}`;
const reservas = (n: number) => `${n} ${n === 1 ? 'reserva' : 'reservas'}`;

const mismos = (base: readonly string[], confirmadas: readonly string[]) => {
  const vistas = new Set(confirmadas);
  return new Set(base).size === vistas.size && base.every((id) => vistas.has(id));
};

export async function comprobarAlcanceSerie(
  lector: LectorDeSesiones, sesionId: string, confirmadas: readonly string[],
  { accion = 'cambiado', cuenta = () => true }: { accion?: Accion; cuenta?: (f: FilaDeSerie) => boolean } = {},
): Promise<Alcance> {
  const { data: origen, error } = await lector.origen(sesionId);
  if (error || !origen) return { ok: false, error: SIN_COMPROBAR_ALCANCE };
  // Una clase suelta se compara consigo misma.
  let filas: FilaDeSerie[] = [{ id: origen.id, inicio: origen.inicio, cancelada: false }];
  if (origen.serie_id) {
    const serie = origen.serie_id;
    const leidas = await paginarTodo<FilaDeSerie>((a, b) => lector.pagina(serie, origen.inicio, a, b));
    if (leidas.error) return { ok: false, error: SIN_COMPROBAR_ALCANCE };
    filas = leidas.data;
  }
  const ids = filas.filter(cuenta).map((f) => f.id);
  if (mismos(ids, confirmadas)) return { ok: true };
  const detalle = ids.length === confirmadas.length
    ? `no son las mismas ${clases(ids.length)} que aquí`
    : `hay ${clases(ids.length)} desde esa fecha y aquí salían ${confirmadas.length}`;
  return { ok: false, enLaBase: ids.length, error: `No se ha ${accion} nada: en la serie ${detalle}. ${RECARGA}` };
}

const TROZO = 100; // los ids viajan en la URL

export async function comprobarReservas(
  pagina: LectorDeReservas, sesionIds: readonly string[], confirmadas: readonly string[], accion: Accion,
): Promise<Alcance> {
  const ids: string[] = [];
  for (let i = 0; i < sesionIds.length; i += TROZO) {
    const trozo = sesionIds.slice(i, i + TROZO);
    const leidas = await paginarTodo<{ id: string }>((a, b) => pagina(trozo, a, b));
    if (leidas.error) return { ok: false, error: SIN_COMPROBAR_ALCANCE };
    ids.push(...leidas.data.map((f) => f.id));
  }
  if (mismos(ids, confirmadas)) return { ok: true };
  const detalle = ids.length === confirmadas.length
    ? `no son las mismas ${reservas(ids.length)} que aquí`
    : `hay ${reservas(ids.length)} en estas clases y aquí salían ${confirmadas.length}`;
  return { ok: false, enLaBase: ids.length, error: `No se ha ${accion} nada: ${detalle}. ${RECARGA}` };
}
