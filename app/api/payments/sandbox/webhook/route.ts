import Stripe from "stripe";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase-admin";
import { anotarEventoPrueba } from "@/lib/payments/modo-prueba-webhook";

export const dynamic = "force-dynamic";

/**
 * Avisos de Stripe del MODO DE PRUEBA. Secreto propio y solo eventos de prueba: por aquí no entra dinero real, y el
 * webhook real no usa este secreto. Sin configuración o sin firma válida, se rechaza.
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
  if (evento.livemode !== false) return NextResponse.json({ error: "Solo eventos de prueba" }, { status: 400 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Sin configurar" }, { status: 503 });
  const r = await anotarEventoPrueba(admin, evento);
  return NextResponse.json(r.body, { status: r.status });
}
