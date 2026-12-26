import Stripe from "stripe";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Avisos de Stripe del MODO DE PRUEBA. Secreto propio y solo eventos de prueba: por aquí no entra dinero real, y el
 * webhook real no usa este secreto. De momento verifica y acusa recibo; anotará la compra de prueba cuando exista.
 */
export async function POST(req: Request) {
  const secreto = process.env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET;
  if (!secreto) return NextResponse.json({ error: "Sin configurar" }, { status: 503 });
  const cuerpo = await req.text();
  let evento: Stripe.Event;
  try {
    evento = Stripe.webhooks.constructEvent(cuerpo, req.headers.get("stripe-signature") ?? "", secreto);
  } catch {
    return NextResponse.json({ error: "Firma no válida" }, { status: 400 });
  }
  if (evento.livemode) return NextResponse.json({ error: "Solo eventos de prueba" }, { status: 400 });
  return NextResponse.json({ received: true });
}
