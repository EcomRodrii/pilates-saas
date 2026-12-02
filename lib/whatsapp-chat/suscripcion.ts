// Para que el chat de reservas reciba mensajes, la cuenta de WhatsApp Business tiene que estar SUSCRITA a la app
// (`POST /{cuenta}/subscribed_apps`). El registro de Meta lo hace solo; la conexión a mano no lo hacía, y el fallo no se veía:
// todo salía «correcto» y no llegaba ningún mensaje (comprobado el 2-dic-2026 con el número de prueba).
//
// ⚠️ La suscripción es a la app DEL TOKEN. Con un token de una app propia del estudio, Meta le manda los mensajes a esa app y no a
// Tentare: la pantalla lo dice, porque aquí no se puede detectar.
//
// PURO salvo por la función de suscripción que se le pasa: así lo prueba `node --test`.

/** El ID de cuenta acaba dentro de una URL hacia Meta: solo cifras. */
const CUENTA_VALIDA = /^\d{5,30}$/;

export type ResultadoSuscripcion =
  | { estado: 'sin-chat' }
  | { estado: 'suscrita' }
  | { estado: 'aviso'; aviso: string };

export async function suscribirParaChat(
  config: Record<string, string> | null | undefined,
  token: string,
  suscribir: (token: string, cuentaId: string) => Promise<{ ok: true } | { ok: false; error: string }>,
): Promise<ResultadoSuscripcion> {
  if (config?.chatReservas !== 'true') return { estado: 'sin-chat' };
  // `wabaId` lo rellena el registro de Meta; `cuentaId` es el que se pega a mano.
  const cuenta = (config.wabaId || config.cuentaId || '').trim();
  if (!cuenta) {
    return { estado: 'aviso', aviso: 'La conexión funciona, pero para que el chat reciba mensajes falta el ID de la cuenta de WhatsApp Business.' };
  }
  if (!CUENTA_VALIDA.test(cuenta)) {
    return { estado: 'aviso', aviso: 'El ID de la cuenta de WhatsApp Business son solo cifras. Cópialo de nuevo desde Meta.' };
  }
  const r = await suscribir(token, cuenta);
  if (!r.ok) {
    return { estado: 'aviso', aviso: `La conexión funciona, pero Meta no ha dejado activar el chat: ${r.error}` };
  }
  return { estado: 'suscrita' };
}
