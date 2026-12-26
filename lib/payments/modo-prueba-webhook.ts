import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MARCA_SANDBOX } from "./sandbox.ts";

const ESTADO_POR_TIPO: Record<string, "PAGADO" | "RECHAZADO"> = {
  "payment_intent.succeeded": "PAGADO",
  "payment_intent.payment_failed": "RECHAZADO",
};

export interface Respuesta {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Anota un aviso de prueba YA VERIFICADO. Solo escribe en `pagos_prueba_*`: ni recibos, ni cuotas, ni reservas, ni
 * correos. El estudio y el pedido tienen que ser los que creó el servidor, con el mismo importe y moneda.
 */
export async function anotarEventoPrueba(admin: SupabaseClient, evento: Stripe.Event): Promise<Respuesta> {
  if (evento.livemode !== false) return { status: 400, body: { error: "Solo eventos de prueba" } };
  const estado = ESTADO_POR_TIPO[evento.type];
  const pi = evento.data.object as Stripe.PaymentIntent;
  const meta = pi.metadata ?? {};
  // Lo que no es un pedido sintético nuestro (incluido «Probar un pago») se acusa y no se escribe.
  if (!estado || meta.tentarePaymentsSandbox !== MARCA_SANDBOX || !meta.tentarePedidoPrueba) {
    return { status: 200, body: { received: true, ignorado: true } };
  }
  const { data: pedido, error } = await admin
    .from("pagos_prueba_pedidos")
    .select("id, studio_id, importe_centimos, moneda, estado")
    .eq("id", meta.tentarePedidoPrueba)
    .eq("studio_id", meta.tentareStudioId ?? "")
    .maybeSingle();
  if (error) return { status: 503, body: { error: "No se pudo leer el pedido" } };
  if (!pedido || pedido.importe_centimos !== pi.amount || pedido.moneda !== pi.currency) {
    return { status: 422, body: { error: "El aviso no corresponde a ningún pedido de prueba" } };
  }
  // El estado va ANTES que la marca de «visto»: si algo falla, Stripe reintenta y repetirlo da lo mismo.
  // Un pedido pagado no vuelve atrás por un rechazo que llegue tarde.
  const cambio = await admin.from("pagos_prueba_pedidos").update({ estado }).eq("id", pedido.id).neq("estado", "PAGADO");
  if (cambio.error) return { status: 503, body: { error: "No se pudo anotar el pedido" } };
  const visto = await admin.from("pagos_prueba_eventos").insert({
    cuenta: evento.account ?? "plataforma",
    evento_id: evento.id,
    studio_id: pedido.studio_id,
    pedido_id: pedido.id,
    tipo: evento.type,
  });
  if (visto.error?.code === "23505") return { status: 200, body: { received: true, repetido: true } };
  if (visto.error) return { status: 503, body: { error: "No se pudo anotar el aviso" } };
  return { status: 200, body: { received: true } };
}
