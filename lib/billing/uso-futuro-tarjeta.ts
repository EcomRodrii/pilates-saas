// P0 del checkout embebido: `setup_future_usage` ya NO es incondicional.
//
// Antes el PaymentIntent llevaba SIEMPRE `setup_future_usage: 'off_session'`,
// y Stripe pintaba en el Payment Element el consentimiento de cargos futuros
// («permites que … cargue en tu tarjeta futuros pagos») incluso en la compra
// de una clase suelta de una invitada — un texto que asusta en un pago de
// 1 €, y encima la tarjeta ni siquiera llegaba a guardarse (el Customer de
// invitada fallaba en producción, ver el catch del handler).
//
// La regla queda atada al TIPO de plan, que es lo que decide si de verdad hay
// un cargo futuro:
//  - MENSUAL   → sí: la renovación automática necesita cobrar off-session.
//  - BONO      → no: se consume por sesiones, no se renueva sola.
//  - PUNTUAL   → no: una clase suelta no tiene ningún cargo futuro.
//
// El webhook no necesita cambio: `metodoReutilizableDe` ya devuelve null
// cuando el PI no pidió guardar la tarjeta, así que simplemente no la guarda.
import type { TipoPlan } from '../types.ts';

export function setupFutureUsageCheckout(tipo: TipoPlan): 'off_session' | undefined {
  return tipo === 'MENSUAL' ? 'off_session' : undefined;
}

/**
 * La misma regla para el Checkout HOSPEDADO (Bizum, enlace de pago, recibos), P16 6-oct-2026.
 *
 * Antes pedía `off_session` para TODO (bonos, clases sueltas, penalizaciones, citas): cada
 * pago guardaba la tarjeta para cobros automáticos sin que la alumna lo pidiera. Decisión del
 * fundador: una tarjeta se guarda solo si hace falta para un cargo futuro (la CUOTA) o si ella
 * marca «Guárdala para la próxima» (eso es el Payment Element de la app, no esta página).
 *  - cuota (MENSUAL) → `off_session` (la renovación se cobra sola);
 *  - un recibo de RENOVACIÓN cuyo tipo no se ha podido saber → `off_session` y aviso: no
 *    guardarla dejaría una cuota sin poder renovarse, que es el fallo caro;
 *  - lo demás (bono, suelta, sin plan, penalización, cita) → nada.
 */
export function usoFuturoCheckoutHospedado(p: {
  tipoPlan: string | null | undefined;
  esReciboDeRenovacion: boolean;
  /** El recibo va atado a una suscripción: si el tipo no se ha podido leer, puede ser una cuota. */
  tieneSuscripcion?: boolean;
}): {
  usoFuturo: 'off_session' | undefined;
  avisar: boolean;
} {
  if (p.tipoPlan === 'MENSUAL') return { usoFuturo: 'off_session', avisar: false };
  const conocido = p.tipoPlan === 'BONO' || p.tipoPlan === 'PUNTUAL' || p.tipoPlan === 'SIN_PLAN';
  // Tipo desconocido (la lectura falló) en un recibo de renovación o atado a una suscripción: podría ser una cuota,
  // y no guardarla la dejaría sin renovarse sola. Se guarda y se avisa.
  if (!conocido && (p.esReciboDeRenovacion || p.tieneSuscripcion)) return { usoFuturo: 'off_session', avisar: true };
  return { usoFuturo: undefined, avisar: false };
}

/**
 * Lo que de verdad se puede prometer (31-12-2026). El webhook solo vincula la tarjeta si la compra la hizo la titular con
 * su sesión o si la ficha nace de ella (`identidad-compra.ts`). Pedir `off_session` cuando ya se sabe que se va a
 * descartar hace que Stripe anuncie un guardado, y una renovación sola, que no van a ocurrir.
 *  · ficha conocida sin sesión (enlace de WhatsApp o de un recibo) → no se pide guardar, y se dice;
 *  · invitada sin ficha → se pide (su ficha puede nacer de este pago), y se avisa de la condición;
 *  · titular con sesión → como siempre.
 */
export function guardadoSegunIdentidad(
  guardado: { usoFuturo: 'off_session' | undefined; avisar: boolean },
  p: { hayFicha: boolean; titularDemostrada: boolean; dondeGuardarla: string },
): { usoFuturo: 'off_session' | undefined; avisar: boolean; aviso?: string } {
  if (!guardado.usoFuturo || p.titularDemostrada) return guardado;
  if (p.hayFicha) {
    return {
      usoFuturo: undefined,
      avisar: false,
      aviso: `Este pago no guarda tu tarjeta y los siguientes no se cobrarán solos. Para guardarla, entra con tu cuenta: ${p.dondeGuardarla}`,
    };
  }
  return { ...guardado, aviso: `Si ya tenías ficha en este estudio, este pago no guarda tu tarjeta. Para guardarla, entra con tu cuenta: ${p.dondeGuardarla}` };
}
