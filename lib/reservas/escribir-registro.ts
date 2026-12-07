// Escritura de un registro interno (algo que se apunta de paso, como una reserva rechazada) que no puede estorbar a nadie.
// Puro, sin `@/`, para poder probarlo con `node --test`.
//
// Un corte suelto entre el servidor y la base de datos (`TypeError: fetch failed`) mandaba un aviso a Sentry y perdía la fila.

import { esFalloDeConexion } from '../errores-conexion.ts';

type Respuesta = { error: { message: string; code?: string } | null };

/**
 * Si la conexión se corta, lo intenta una vez más. `escribir` tiene que mandar SIEMPRE la misma fila, con el mismo id: así
 * repetir no duplica. Devuelve el error que merece aviso, o `null`.
 */
export async function escribirRegistro(
  escribir: () => PromiseLike<Respuesta>,
  esperaMs = 300,
): Promise<Respuesta['error']> {
  const { error } = await escribir();
  if (!error || !esFalloDeConexion(error.message)) return error;
  await new Promise((r) => setTimeout(r, esperaMs));
  const { error: segundo } = await escribir();
  // 23505: la primera sí había llegado y lo que se perdió fue la respuesta.
  if (!segundo || segundo.code === '23505' || esFalloDeConexion(segundo.message)) return null;
  return segundo;
}
