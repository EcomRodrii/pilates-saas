// Qué hacer con un envío que NO devolvió «ok». La clase decide si se puede volver a intentar sin riesgo de duplicar:
//   DEFINITIVO   el proveedor lo rechazó con certeza (número inválido, token revocado, fuera de ventana…): no se reintenta.
//   RECUPERABLE  el proveedor certifica que NO lo aceptó y el motivo es pasajero (límite de ritmo, sin conexión): se reintenta con tope.
//   INCIERTO     puede que el proveedor lo haya aceptado (timeout, corte, 5xx, respuesta ilegible): NO se reenvía; se concilia por webhook.
// Ante la duda, INCIERTO: un mensaje duplicado a la clienta y su coste de conversación cuestan más que uno pendiente de revisar.
export type ClaseFallo = 'DEFINITIVO' | 'RECUPERABLE' | 'INCIERTO';

// Códigos de la Graph API que indican límite de ritmo / capacidad: Meta responde ANTES de aceptar, así que no hay mensaje.
const CODIGOS_META_RECUPERABLES = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);
// Errores de conexión que ocurren ANTES de que la petición llegue al proveedor.
const ERRORES_SIN_CONEXION = new Set(['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH']);

export function clasificarFalloWhatsApp(p: {
  /** Estado HTTP si hubo respuesta. */
  status?: number;
  /** `error.code` del cuerpo de Meta si lo trae. */
  codigoMeta?: number;
  /** Excepción de `fetch` (timeout, red) si no hubo respuesta. */
  excepcion?: unknown;
}): ClaseFallo {
  if (p.status === undefined) {
    const e = p.excepcion as { name?: string; code?: string; cause?: { code?: string } } | undefined;
    const codigo = e?.cause?.code ?? e?.code;
    if (codigo && ERRORES_SIN_CONEXION.has(codigo)) return 'RECUPERABLE';
    return 'INCIERTO'; // timeout (TimeoutError/AbortError), reset, corte a mitad: la petición pudo llegar
  }
  // Un 5xx o un 408 es siempre incierto, aunque traiga un código de ritmo: el servidor pudo procesar el mensaje.
  if (p.status >= 500 || p.status === 408) return 'INCIERTO';
  if (p.codigoMeta !== undefined && CODIGOS_META_RECUPERABLES.has(p.codigoMeta)) return 'RECUPERABLE';
  if (p.status === 429) return 'RECUPERABLE';
  if (p.status >= 400) return 'DEFINITIVO';
  return 'INCIERTO'; // 3xx u otra respuesta inesperada
}
