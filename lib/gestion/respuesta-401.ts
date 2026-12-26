// Tentare Manager: qué hacer con un 401 del servidor. PURO (sin `@/`): lo prueba el runner de Node.
//
// Las rutas del equipo contestan 401 a un token caducado, y lo mismo cuando no han podido LEER a qué estudio pertenece
// quien pregunta. Tomar lo segundo por lo primero sacaba al login a quien estaba dentro: el login veía la sesión viva y
// lo devolvía a Manager, y la pantalla parecía romperse sola.

/**
 * Pide, y si la contestación es un 401 con la sesión viva, vuelve a pedir una vez. El 401 sale antes de hacer nada, así
 * que repetir no duplica ninguna escritura. Si insiste, se le pregunta a auth (`revocada`): una sesión cerrada desde
 * otro sitio sigue pareciendo viva hasta que caduca su token, y «Reintentar» no la arregla. Si no lo está, se entrega
 * como fallo del servidor, no como sesión caducada.
 */
export async function pedirSinExpulsar(
  pedir: () => Promise<Response>, sigueDentro: () => Promise<boolean>, revocada: () => Promise<boolean>,
): Promise<Response> {
  const res = await pedir();
  if (res.status !== 401 || !(await sigueDentro())) return res;
  const otra = await pedir();
  if (otra.status !== 401 || await revocada()) return otra;
  return new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } });
}

/** ¿Vale la sesión? Solo un «no» del servidor la da por perdida: sin red o con él caído, no se echa a nadie. */
export const sesionViva = (tipo: 'ok' | 'sin-sesion' | 'sin-acceso' | 'doble-factor' | 'sin-red' | 'error'): boolean =>
  tipo === 'ok' || tipo === 'sin-red' || tipo === 'error';
