import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { paramsReembolso } from "../billing/reembolso-params.ts";
import type {
  AlmacenDevoluciones,
  ProveedorDevoluciones,
  SolicitudDevolucion,
} from "./devolucion.ts";
function fila(s: SolicitudDevolucion) {
  return {
    id: s.operacionId,
    studio_id: s.studioId,
    recibo_id: s.reciboId,
    stripe_account_id: s.cuenta,
    payment_intent_id: s.pagoId,
    importe_centimos: s.importeCentimos,
    moneda: s.moneda,
    actor_id: s.actorId,
    estado: s.estado,
    stripe_refund_id: s.refundId,
    creado_en: s.creadaEn,
  };
}
function solicitud(r: Record<string, unknown>): SolicitudDevolucion {
  return {
    operacionId: r.id as string,
    studioId: r.studio_id as string,
    reciboId: r.recibo_id as string,
    cuenta: r.stripe_account_id as string,
    pagoId: r.payment_intent_id as string,
    importeCentimos: r.importe_centimos as number,
    moneda: r.moneda as string,
    actorId: r.actor_id as string,
    actorNombre: `Usuario ${String(r.actor_id).slice(0, 8)}`,
    estado: r.estado as SolicitudDevolucion["estado"],
    refundId: r.stripe_refund_id as string | null,
    creadaEn: r.creado_en as string,
  };
}
export function almacenDevoluciones(
  admin: SupabaseClient,
): AlmacenDevoluciones {
  const leer = async (q: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await q;
    if (error) throw new Error("No se pudo consultar la devolución");
    return data ? solicitud(data as unknown as Record<string, unknown>) : null;
  };
  return {
    buscar: (id, studioId) =>
      leer(
        admin
          .from("payments_devoluciones")
          .select("*")
          .eq("id", id)
          .eq("studio_id", studioId)
          .maybeSingle(),
      ),
    activa: (reciboId, studioId) =>
      leer(
        admin
          .from("payments_devoluciones")
          .select("*")
          .eq("recibo_id", reciboId)
          .eq("studio_id", studioId)
          .in("estado", ["preparando", "enviando", "pendiente", "incierto"])
          .maybeSingle(),
      ),
    insertar: async (s) => {
      const { error } = await admin
        .from("payments_devoluciones")
        .insert(fila(s));
      if (error?.code === "23505") return false;
      if (error)
        throw new Error(
          "No se pudo guardar la solicitud; no se ha devuelto dinero.",
        );
      return true;
    },
    actualizar: async (id, studioId, c) => {
      const { data, error } = await admin
        .from("payments_devoluciones")
        .update({
          estado: c.estado,
          stripe_refund_id: c.refundId,
          actualizado_en: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("studio_id", studioId)
        .select("id")
        .single();
      if (error || !data)
        throw new Error("No se pudo confirmar el registro de la devolución");
    },
  };
}
function estado(r: Stripe.Refund) {
  return {
    id: r.id,
    estado:
      r.status === "succeeded"
        ? ("confirmada" as const)
        : r.status === "failed"
          ? ("fallida" as const)
          : r.status === "canceled"
            ? ("cancelada" as const)
            : ("pendiente" as const),
  };
}
export function proveedorDevoluciones(stripe: Stripe): ProveedorDevoluciones {
  return {
    disponible: async (s) => {
      const pi = await stripe.paymentIntents.retrieve(
        s.pagoId,
        { expand: ["latest_charge"] },
        { stripeAccount: s.cuenta },
      );
      const ch = pi.latest_charge;
      if (
        pi.status !== "succeeded" ||
        !ch ||
        typeof ch === "string" ||
        pi.currency !== s.moneda
      )
        throw new Error("El cobro no permite una devolución");
      return pi.amount_received - ch.amount_refunded;
    },
    crear: async (s) => {
      const pi = await stripe.paymentIntents.retrieve(
        s.pagoId,
        {},
        { stripeAccount: s.cuenta },
      );
      return estado(
        await stripe.refunds.create(
          {
            ...paramsReembolso(s.pagoId, pi.application_fee_amount),
            amount: s.importeCentimos,
            metadata: { tentarePaymentsOperacion: s.operacionId },
          },
          {
            stripeAccount: s.cuenta,
            idempotencyKey: `tentare-payments-refund-${s.operacionId}`,
          },
        ),
      );
    },
    consultar: async (id, cuenta) =>
      estado(await stripe.refunds.retrieve(id, {}, { stripeAccount: cuenta })),
  };
}
