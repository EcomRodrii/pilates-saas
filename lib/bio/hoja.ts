// La hoja de reserva de Bio y el cobro que pueda tener en marcha dentro (/reservar, en un marco).

export const AVISO_COBRO = 'tentare:cobro';

/** `true`/`false` si el mensaje es el aviso de cobro de nuestro propio origen; `null` si es cualquier otra cosa. */
export function leeAvisoDeCobro(origen: string, datos: unknown, propio: string): boolean | null {
  const d = datos as { tipo?: unknown; enVuelo?: unknown } | null;
  return origen === propio && d?.tipo === AVISO_COBRO ? d.enVuelo === true : null;
}

/** Con un cobro en marcha no se cambia de hoja: otra encima lo cortaría, u ofrecería pagar dos veces. */
export const enlaceDeLaHoja = (actual: string | null, pedido: string, cobrando: boolean): string =>
  cobrando && actual ? actual : pedido;
