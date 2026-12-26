// La vuelta del banco cuando la verificación sale a página completa (checkout-embebido.tsx). `redirect_status` lo añade
// Stripe, pero cualquiera puede escribirlo en la dirección: solo elige el texto, nunca da un pago por bueno.

export type RetornoDelBanco = 'rechazado' | 'sin-saber';

export const MENSAJE_BANCO_RECHAZADO = 'Tu banco no ha autorizado el pago, así que no se ha completado. Puedes intentarlo de nuevo.';

/** `null` si no se vuelve de pagar. Quita de `params` el marcador y lo que añade Stripe (lleva el secreto del cobro). */
export function leerRetornoDelBanco(params: URLSearchParams): RetornoDelBanco | null {
  if (params.get('tentare_pago') !== 'retorno') return null;
  const retorno = params.get('redirect_status') === 'failed' ? 'rechazado' : 'sin-saber';
  for (const p of ['tentare_pago', 'payment_intent', 'payment_intent_client_secret', 'redirect_status']) params.delete(p);
  return retorno;
}
