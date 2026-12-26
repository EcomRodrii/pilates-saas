import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MARCA_SANDBOX } from "./sandbox.ts";

export type ResultadoPagoPrueba = { ok: true; url: string } | { ok: false; status: number; error: string };

/**
 * Pago de prueba de una tarifa en la página de Stripe (modo test): tarjeta, rechazo y 3DS los enseña Stripe.
 * El importe sale de la tarifa del estudio, nunca del navegador, y solo se crea un pedido en `pagos_prueba_pedidos`:
 * ni recibo, ni cuota, ni reserva, ni correo. `stripe` tiene que ser el cliente de la clave de prueba.
 */
export async function crearPagoPrueba(
  admin: SupabaseClient,
  stripe: Stripe,
  { studioId, planId, base }: { studioId: string; planId: string; base: string },
): Promise<ResultadoPagoPrueba> {
  const plan = await admin.from("planes_tarifa").select("nombre, precio").eq("id", planId).eq("studio_id", studioId).maybeSingle();
  if (plan.error) return { ok: false, status: 503, error: "No se pudo leer la tarifa." };
  const centimos = Math.round(Number(plan.data?.precio ?? 0) * 100);
  if (!plan.data || centimos < 50) return { ok: false, status: 400, error: "Elige una tarifa de al menos 0,50 €." };

  const pedido = `psbx_${randomUUID().replace(/-/g, "")}`;
  const alta = await admin.from("pagos_prueba_pedidos").insert({ id: pedido, studio_id: studioId, importe_centimos: centimos });
  if (alta.error) return { ok: false, status: 503, error: "No se pudo crear el pago de prueba." };

  const vuelta = `${base}/configuracion/payments?pago_prueba=`;
  try {
    const sesion = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        payment_method_types: ["card"],
        line_items: [
          { quantity: 1, price_data: { currency: "eur", unit_amount: centimos, product_data: { name: `PRUEBA · ${plan.data.nombre}` } } },
        ],
        payment_intent_data: {
          metadata: { tentarePaymentsSandbox: MARCA_SANDBOX, tentarePedidoPrueba: pedido, tentareStudioId: studioId },
        },
        success_url: `${vuelta}hecho`,
        cancel_url: `${vuelta}cancelado`,
      },
      { idempotencyKey: pedido },
    );
    if (!sesion.url || sesion.livemode) throw new Error("sesión no válida");
    return { ok: true, url: sesion.url };
  } catch {
    return { ok: false, status: 502, error: "Stripe no ha abierto el pago de prueba. No se ha cobrado nada." };
  }
}
