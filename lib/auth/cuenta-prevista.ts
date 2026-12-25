/**
 * De qué cuenta es la pantalla que manda la petición.
 *
 * La sesión vive en el almacenamiento del navegador, que comparten todas las
 * pestañas: si otra persona entra en otra, la petición de esta sale con SU token
 * y el servidor, que solo mira el token, reservaría y gastaría el bono de quien
 * no ha tocado nada. La pantalla dice de quién es y el servidor compara.
 *
 * No da permiso a nadie: solo puede quitar. Sin cabecera, manda el token, como siempre.
 */
export const CABECERA_CUENTA_PREVISTA = 'x-cuenta-prevista';

export function esLaCuentaPrevista(prevista: string | null | undefined, userId: string): boolean {
  return !prevista || prevista === userId;
}
