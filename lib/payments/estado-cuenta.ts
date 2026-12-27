import type { EstadoCuentaPayments } from "./modelo.ts";

export interface VistaEstadoCuenta {
  tono: "ok" | "aviso" | "error" | "neutro";
  titulo: string;
  detalle: string | null;
  /** Qué se ofrece: conectar, completar o revisar la verificación, o ir a Stripe. */
  accion: "conectar" | "completar" | "revisar" | "stripe";
}

/** Lo que se enseña arriba en Pagos. «Conectado» no es «acepta pagos»: eso lo dice `cobrosActivos`. */
export function estadoDeCuenta(
  c: Pick<EstadoCuentaPayments, "conectada" | "cobrosActivos" | "faltan" | "pendienteVerificacion" | "motivo">,
  enPrueba: boolean,
): VistaEstadoCuenta {
  if (!c.conectada)
    return {
      tono: "neutro",
      titulo: "Stripe sin conectar",
      detalle: "Conecta tu cuenta para cobrar de verdad. Si solo quieres ver cómo es el pago, puedes probarlo sin cobrar al final de esta página.",
      accion: "conectar",
    };
  if (c.motivo?.startsWith("rejected"))
    return { tono: "error", titulo: "Stripe ha rechazado la cuenta: no aceptas pagos", detalle: "Consulta el motivo en tu cuenta de Stripe.", accion: "stripe" };
  if (c.cobrosActivos)
    return enPrueba
      ? { tono: "aviso", titulo: "Stripe conectado · Cobros en pausa por el modo de prueba", detalle: "Tu cuenta puede cobrar, pero tus alumnas no pueden pagar hasta que lo desactives.", accion: "revisar" }
      : { tono: "ok", titulo: "Stripe conectado · Aceptas pagos", detalle: c.faltan.length ? "Stripe te pide más datos: complétalos para que los cobros no se interrumpan." : null, accion: "revisar" };
  if (c.faltan.length)
    return { tono: "aviso", titulo: "Stripe conectado, pero todavía no aceptas pagos", detalle: "Faltan datos en tu cuenta de Stripe.", accion: "completar" };
  if (c.pendienteVerificacion.length || /pending_verification|under_review/.test(c.motivo ?? ""))
    return { tono: "aviso", titulo: "Stripe está revisando tu cuenta: todavía no aceptas pagos", detalle: "No tienes que enviar nada más hasta que Stripe lo pida.", accion: "revisar" };
  return { tono: "error", titulo: "Stripe conectado, pero los pagos están restringidos", detalle: "Entra en tu cuenta de Stripe para ver qué necesita.", accion: "stripe" };
}
