import { modoDeClave } from "../billing/modo-stripe.ts";
export const MARCA_SANDBOX = "tentare-payments-v1";
export function claveSandbox(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const key = env.STRIPE_PAYMENTS_SANDBOX_SECRET_KEY;
  // Clave dedicada. No intercambia variables, cuentas Connect ni flags del cobro real.
  return modoDeClave(key) === "test" && key !== env.STRIPE_SECRET_KEY
    ? key!
    : null;
}
export function eventoSandbox(e: {
  livemode: boolean;
  data: { object: unknown };
}): boolean {
  const obj = e.data.object as { metadata?: Record<string, string> } | null;
  return !e.livemode && obj?.metadata?.tentarePaymentsSandbox === MARCA_SANDBOX;
}
export function parametrosPrueba(caso: "aprobado" | "rechazado") {
  return {
    amount: 5900,
    currency: "eur",
    confirm: true,
    payment_method:
      caso === "aprobado" ? "pm_card_visa" : "pm_card_chargeDeclined",
    automatic_payment_methods: {
      enabled: true,
      allow_redirects: "never" as const,
    },
    // Sin estudio, cliente, recibo, reserva, origen de entrega ni email.
    metadata: { tentarePaymentsSandbox: MARCA_SANDBOX },
  };
}
