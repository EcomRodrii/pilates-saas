/**
 * El valor al azar con el que ESTE navegador reconoce los pagos de una clase que empezó sin cuenta. Es lo que permite, si
 * recarga, se pierde la respuesta o abre otra pestaña, seguir con el suyo o cerrarlo; desde otro navegador, con el mismo
 * correo, no se puede. El servidor solo guarda su hash.
 *
 * No identifica a nadie: es un número al azar, distinto en cada navegador, y se tira a los dos días sin usarlo (una página
 * de Stripe vive uno como mucho).
 */
export const CLAVE_INTENTO_DE_PAGO = 'tentare-intento-de-pago';
const VIDA_MS = 48 * 3600 * 1000;

export function intentoDePago(ahoraMs = Date.now()): string | undefined {
  try {
    let valor: string | null = null;
    try {
      const v = JSON.parse(localStorage.getItem(CLAVE_INTENTO_DE_PAGO) ?? 'null') as { valor?: unknown; en?: unknown } | null;
      if (typeof v?.valor === 'string' && typeof v.en === 'number' && ahoraMs - v.en < VIDA_MS) valor = v.valor;
    } catch { /* estropeado: se hace otro */ }
    valor ??= crypto.randomUUID();
    localStorage.setItem(CLAVE_INTENTO_DE_PAGO, JSON.stringify({ valor, en: ahoraMs }));
    return valor;
  } catch { return undefined; /* sin almacén no hay con qué reconocerlo después: no se manda */ }
}

/** Al cerrar sesión o cambiar de cuenta. */
export function olvidarIntentoDePago() {
  try { localStorage.removeItem(CLAVE_INTENTO_DE_PAGO); } catch { /* inaccesible: no había nada guardado */ }
}
