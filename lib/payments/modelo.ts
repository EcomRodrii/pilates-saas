import type Stripe from "stripe";
import { situacionRecibo } from "../billing/situacion-recibo.ts";

export interface TransaccionPayments {
  id: string;
  origen: "stripe" | "manual" | "sin-confirmar";
  cliente: string;
  concepto: string;
  fecha: number;
  importe: number;
  moneda: string;
  metodo: string;
  estado: string;
  reciboId: string | null;
  socioId: string | null;
  reservaId: string | null;
  comision: number | null;
  neto: number | null;
  disponibleEn: number | null;
  devuelto: number;
  reciboUrl: string | null;
  fallo: string | null;
  siguientePaso: string | null;
  movimientoId: string | null;
  comisiones?: { tipo: string; importe: number; moneda: string }[];
}
export interface MovimientoPayments {
  id: string;
  tipo: string;
  concepto: string | null;
  importe: number;
  comision: number;
  neto: number;
  moneda: string;
  pagoId: string | null;
}
export interface IngresoPayments {
  id: string;
  estado: Stripe.Payout["status"];
  importe: number;
  moneda: string;
  llegada: number | null;
  fallo: string | null;
  automatico: boolean;
}
export interface DesgloseIngreso {
  ingreso: IngresoPayments;
  movimientos: MovimientoPayments[];
  completo: boolean;
  conciliado: boolean;
  motivo: string | null;
  cobros: number;
  devoluciones: number;
  comisiones: number;
  ajustes: number;
}
export interface EstadoCuentaPayments {
  conectada: boolean;
  cobrosActivos: boolean;
  ingresosActivos: boolean;
  faltan: string[];
  pendienteVerificacion: string[];
  motivo: string | null;
  metodos: { nombre: string; estado: string }[];
  puedeConfigurar: boolean;
  sandboxDisponible: boolean;
  /** Viaja con la cuenta: sin saberlo no se puede decir que se aceptan pagos. */
  modoPrueba: boolean;
}
export interface ReciboPayments {
  id: string;
  studio_id: string;
  socio_id: string | null;
  concepto: string;
  importe: number;
  estado: string;
  metodo_cobro: string | null;
  conciliado_por: string | null;
  fecha_cobro: string | null;
  stripe_payment_intent_id: string | null;
  importe_devuelto: number | null;
  checkout_session_id?: string | null;
}
export function origenRecibo(r: ReciboPayments): "manual" | "sin-confirmar" {
  // La ausencia de un PI no demuestra que un Bizum/tarjeta antiguo fuese manual.
  return r.conciliado_por === "manual" ||
    ["EFECTIVO", "TRANSFERENCIA"].includes(r.metodo_cobro ?? "")
    ? "manual"
    : "sin-confirmar";
}
export function transaccionManual(
  r: ReciboPayments,
  cliente: string,
): TransaccionPayments {
  return {
    id: r.id,
    origen: origenRecibo(r),
    cliente,
    concepto: r.concepto,
    fecha: Date.parse(r.fecha_cobro ?? "") / 1000 || 0,
    importe: Math.round(Number(r.importe) * 100),
    moneda: "eur",
    metodo: r.metodo_cobro ?? "Sin especificar",
    estado: situacionRecibo({
      estado: r.estado,
      importe: r.importe,
      importeDevuelto: r.importe_devuelto,
    }),
    reciboId: r.id,
    socioId: r.socio_id,
    reservaId: null,
    comision: null,
    neto: null,
    disponibleEn: null,
    devuelto: Math.round(Number(r.importe_devuelto ?? 0) * 100),
    reciboUrl: null,
    fallo: null,
    siguientePaso: "Este registro no forma parte del saldo de Stripe.",
    movimientoId: null,
  };
}
export function transaccionStripe(
  pi: Stripe.PaymentIntent,
  r: ReciboPayments | null,
  cliente: string,
): TransaccionPayments {
  const cargo =
    pi.latest_charge && typeof pi.latest_charge !== "string"
      ? pi.latest_charge
      : null;
  const btOriginal =
    cargo?.balance_transaction && typeof cargo.balance_transaction !== "string"
      ? cargo.balance_transaction
      : null;
  // Las cifras en otra moneda no se presentan como euros del cobro.
  const bt = btOriginal?.currency === pi.currency ? btOriginal : null;
  const detalles = cargo?.payment_method_details;
  const tipo = detalles?.type;
  const metodo =
    tipo === "card"
      ? `Tarjeta ${detalles?.card?.brand ?? ""} · ${detalles?.card?.last4 ?? ""}`
      : tipo === "sepa_debit"
        ? "Adeudo SEPA"
        : tipo === "bizum"
          ? "Bizum"
          : (tipo ?? "Por confirmar");
  const fallo =
    pi.last_payment_error?.decline_code ??
    pi.last_payment_error?.code ??
    cargo?.failure_code;
  return {
    id: pi.id,
    origen: "stripe",
    cliente,
    concepto: r?.concepto ?? pi.description ?? "Cobro sin recibo vinculado",
    fecha: pi.created,
    importe: pi.status === "succeeded" ? pi.amount_received : pi.amount,
    moneda: pi.currency,
    metodo,
    estado: cargo?.amount_refunded
      ? "refund_recorded"
      : fallo
        ? "failed"
        : pi.status,
    reciboId: r?.id ?? null,
    socioId: r?.socio_id ?? null,
    // Solo se publican enlaces de Tentare validados contra el estudio, nunca metadata arbitraria.
    reservaId: null,
    comision: bt?.fee ?? null,
    neto: bt?.net ?? null,
    disponibleEn: bt?.available_on ?? null,
    devuelto: cargo?.amount_refunded ?? 0,
    reciboUrl: cargo?.receipt_url?.startsWith("https://pay.stripe.com/")
      ? cargo.receipt_url
      : null,
    fallo: fallo ? "El proveedor no ha aceptado el cobro." : null,
    siguientePaso: fallo
      ? "Pide al cliente otro método o revisa el recibo antes de reintentar. No se ha confirmado el cobro."
      : pi.status === "requires_action"
        ? "El cliente debe completar la autenticación del pago."
        : pi.status === "processing"
          ? "Stripe está procesando el pago; espera su confirmación antes de repetirlo."
          : null,
    comisiones: bt?.fee_details.map((f) => ({
      tipo: f.type,
      importe: f.amount,
      moneda: f.currency,
    })),
    movimientoId: btOriginal?.id ?? null,
  };
}
export function ingresoStripe(p: Stripe.Payout): IngresoPayments {
  return {
    id: p.id,
    estado: p.status,
    importe: p.amount,
    moneda: p.currency,
    llegada: p.arrival_date || null,
    fallo: p.failure_code
      ? "El banco no ha aceptado el ingreso. Revisa la cuenta bancaria con Stripe."
      : null,
    automatico: p.automatic,
  };
}
export function conciliarIngreso(
  p: Stripe.Payout,
  movimientos: Stripe.BalanceTransaction[],
  completo: boolean,
): DesgloseIngreso {
  // El movimiento de salida no es un cobro que contribuya al propio ingreso.
  const entradas = movimientos.filter((m) => m.type !== "payout");
  const lista = entradas.map((m) => {
    const source = m.source && typeof m.source !== "string" ? m.source : null;
    const pi =
      source && "payment_intent" in source ? source.payment_intent : null;
    return {
      id: m.id,
      tipo: m.type,
      concepto: m.description,
      importe: m.amount,
      comision: m.fee,
      neto: m.net,
      moneda: m.currency,
      pagoId: typeof pi === "string" ? pi : (pi?.id ?? null),
    };
  });
  const cobros = entradas
    .filter((m) => m.type === "charge" || m.type === "payment")
    .reduce((n, m) => n + m.amount, 0);
  const devoluciones = -entradas
    .filter((m) => m.type === "refund" || m.type === "payment_refund")
    .reduce((n, m) => n + m.amount, 0);
  const comisiones = entradas.reduce((n, m) => n + m.fee, 0);
  const ajustes = entradas
    .filter(
      (m) =>
        !["charge", "payment", "refund", "payment_refund"].includes(m.type),
    )
    .reduce((n, m) => n + m.amount, 0);
  const conciliado =
    p.automatic &&
    completo &&
    entradas.length > 0 &&
    entradas.every((m) => m.currency === p.currency) &&
    entradas.reduce((n, m) => n + m.net, 0) === p.amount;
  return {
    ingreso: ingresoStripe(p),
    movimientos: lista,
    completo,
    conciliado,
    cobros,
    devoluciones,
    comisiones,
    ajustes,
    motivo: !p.automatic
      ? "Stripe no ofrece este desglose para ingresos manuales. No vinculamos cobros por fecha o importe."
      : !completo
        ? "El desglose está incompleto. No se puede afirmar qué cobros componen este ingreso."
        : !conciliado
          ? "Los movimientos disponibles no reconcilian exactamente con el ingreso. No se asignan cobros por aproximación."
          : null,
  };
}
