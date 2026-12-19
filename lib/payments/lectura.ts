import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  transaccionStripe,
  transaccionManual,
  ingresoStripe,
  conciliarIngreso,
  type ReciboPayments,
} from "./modelo.ts";

const COLUMNAS =
  "id,studio_id,socio_id,concepto,importe,estado,metodo_cobro,conciliado_por,fecha_cobro,stripe_payment_intent_id,importe_devuelto,checkout_session_id";
async function nombres(
  admin: SupabaseClient,
  studioId: string,
  recibos: ReciboPayments[],
) {
  const ids = [
    ...new Set(recibos.flatMap((r) => (r.socio_id ? [r.socio_id] : []))),
  ];
  if (!ids.length) return new Map<string, string>();
  const { data, error } = await admin
    .from("socios")
    .select("id,nombre,apellidos")
    .eq("studio_id", studioId)
    .in("id", ids);
  if (error) throw new Error("No se pudieron leer los clientes");
  return new Map(
    (data ?? []).map((s) => [
      s.id as string,
      [s.nombre, s.apellidos].filter(Boolean).join(" "),
    ]),
  );
}
export async function leerTransacciones(
  admin: SupabaseClient,
  stripe: Stripe | null,
  studioId: string,
  cuenta: string | null,
  opciones: { stripeAfter?: string; manualOffset: number },
) {
  const { data, error } =
    opciones.manualOffset < 0
      ? { data: [], error: null }
      : await admin
          .from("recibos")
          .select(COLUMNAS)
          .eq("studio_id", studioId)
          .is("stripe_payment_intent_id", null)
          .in("estado", ["COBRADO", "DEVUELTO"])
          .order("fecha_cobro", { ascending: false })
          .order("id")
          .range(opciones.manualOffset, opciones.manualOffset + 19);
  if (error) throw new Error("No se pudieron leer los recibos");
  const manuales = (data ?? []) as unknown as ReciboPayments[];
  let pagos: Stripe.PaymentIntent[] = [],
    masStripe = false,
    aviso: string | null = null;
  if (cuenta && stripe && opciones.stripeAfter !== "fin") {
    try {
      const pagina = await stripe.paymentIntents.list(
        {
          limit: 20,
          ...(opciones.stripeAfter
            ? { starting_after: opciones.stripeAfter }
            : {}),
          expand: ["data.latest_charge.balance_transaction"],
        },
        { stripeAccount: cuenta },
      );
      pagos = pagina.data;
      masStripe = pagina.has_more;
    } catch {
      aviso =
        "No se pudieron consultar los cobros de Stripe. Los registros manuales siguen disponibles.";
    }
  } else if (cuenta && !stripe)
    aviso =
      "Stripe no está disponible en este entorno. No se muestran saldos ni comisiones estimados.";
  let recibos: ReciboPayments[] = [];
  if (pagos.length) {
    const r = await admin
      .from("recibos")
      .select(COLUMNAS)
      .eq("studio_id", studioId)
      .in(
        "stripe_payment_intent_id",
        pagos.map((p) => p.id),
      );
    if (r.error) throw new Error("No se pudieron vincular los recibos");
    recibos = (r.data ?? []) as unknown as ReciboPayments[];
  }
  const clientes = await nombres(admin, studioId, [...manuales, ...recibos]);
  const porPI = new Map(recibos.map((r) => [r.stripe_payment_intent_id, r]));
  return {
    transacciones: [
      ...pagos.map((pi) => {
        const r = porPI.get(pi.id) ?? null;
        return transaccionStripe(
          pi,
          r,
          r?.socio_id
            ? (clientes.get(r.socio_id) ?? "Cliente sin vincular")
            : "Cliente sin vincular",
        );
      }),
      ...manuales.map((r) =>
        transaccionManual(
          r,
          r.socio_id
            ? (clientes.get(r.socio_id) ?? "Cliente sin vincular")
            : "Sin cliente",
        ),
      ),
    ].sort((a, b) => b.fecha - a.fecha),
    stripeAfter: masStripe ? (pagos.at(-1)?.id ?? null) : null,
    manualOffset: manuales.length === 20 ? opciones.manualOffset + 20 : null,
    aviso,
  };
}
export async function leerDesglose(
  stripe: Stripe,
  cuenta: string,
  payout: Stripe.Payout,
) {
  if (!payout.automatic) return conciliarIngreso(payout, [], false);
  const movimientos: Stripe.BalanceTransaction[] = [];
  let cursor: string | undefined,
    completo = false;
  for (let pagina = 0; pagina < 5; pagina++) {
    const r = await stripe.balanceTransactions.list(
      {
        payout: payout.id,
        limit: 100,
        ...(cursor ? { starting_after: cursor } : {}),
        expand: ["data.source"],
      },
      { stripeAccount: cuenta },
    );
    movimientos.push(...r.data);
    if (!r.has_more) {
      completo = true;
      break;
    }
    cursor = r.data.at(-1)?.id;
    if (!cursor) break;
  }
  return conciliarIngreso(payout, movimientos, completo);
}
export async function leerIngresos(
  stripe: Stripe,
  cuenta: string,
  after?: string,
) {
  const [pagina, saldo] = await Promise.all([
    stripe.payouts.list(
      { limit: 20, ...(after ? { starting_after: after } : {}) },
      { stripeAccount: cuenta },
    ),
    stripe.balance.retrieve({}, { stripeAccount: cuenta }),
  ]);
  return {
    ingresos: pagina.data.map(ingresoStripe),
    after: pagina.has_more ? (pagina.data.at(-1)?.id ?? null) : null,
    disponible: saldo.available.map((m) => ({
      importe: m.amount,
      moneda: m.currency,
    })),
    pendiente: saldo.pending.map((m) => ({
      importe: m.amount,
      moneda: m.currency,
    })),
  };
}
export async function ingresoDeMovimiento(
  stripe: Stripe,
  cuenta: string,
  movimientoId: string | null,
) {
  if (!movimientoId)
    return {
      ingreso: null,
      motivo:
        "Stripe todavía no ha confirmado el movimiento de saldo de este cobro.",
    };
  const pagina = await stripe.payouts.list(
    { limit: 10 },
    { stripeAccount: cuenta },
  );
  for (const p of pagina.data) {
    if (!p.automatic || p.status === "failed" || p.status === "canceled")
      continue;
    try {
      const desglose = await leerDesglose(stripe, cuenta, p);
      if (desglose.movimientos.some((m) => m.id === movimientoId))
        return { ingreso: ingresoStripe(p), motivo: null };
    } catch {
      /* Una consulta fallida no demuestra que el cobro no se ingresara. */
    }
  }
  return {
    ingreso: null,
    motivo:
      "No hay un ingreso vinculado confirmado entre los 10 últimos consultados. La fecha disponible en Stripe no es la fecha de llegada al banco.",
  };
}
