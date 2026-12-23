// Cuántos avisos de clase salen a la vez desde un mismo navegador o una misma petición.
//
// Reduce las ráfagas, pero NO garantiza el límite de Resend (10 peticiones por segundo para toda la cuenta, que
// comparten todos los estudios, los correos de acceso y el resto de envíos): no reserva cuota ni es una cola. Si aun
// así llega un 429 se reintenta, y si se agotan los intentos el aviso cuenta como no enviado.
export const AVISOS_A_LA_VEZ = 4;
