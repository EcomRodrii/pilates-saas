import Stripe from "stripe";
import { type NextRequest } from "next/server";
import {
  contextoPayments,
  respuestaPayments,
  clientePayments,
} from "@/lib/payments/servidor";
import { modoDeClave } from "@/lib/billing/modo-stripe";
import { claveSandbox, parametrosPrueba } from "@/lib/payments/sandbox";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const ctx = await contextoPayments(req, true);
  if ("error" in ctx) return ctx.error;
  const body = await req.json().catch(() => null);
  if (body?.caso !== "aprobado" && body?.caso !== "rechazado")
    return respuestaPayments({ error: "Elige aprobado o rechazado." }, 400);
  const key = claveSandbox();
  if (!key)
    return respuestaPayments(
      {
        error:
          "La prueba necesita un sandbox de Stripe separado. Los cobros reales siguen funcionando.",
      },
      503,
    );
  const stripe = new Stripe(key, {
    apiVersion: "2026-06-24.dahlia",
    maxNetworkRetries: 1,
    timeout: 10000,
  });
  try {
    // Si el cobro principal también es test, debe ser OTRA cuenta de Stripe.
    if (modoDeClave(process.env.STRIPE_SECRET_KEY) === "test") {
      const [sandbox, principal] = await Promise.all([
        stripe.accounts.retrieve(null),
        clientePayments().accounts.retrieve(null),
      ]);
      if (sandbox.id === principal.id)
        return respuestaPayments(
          {
            error:
              "Configura una cuenta sandbox distinta de la cuenta de cobros.",
          },
          503,
        );
    }
    const pi = await stripe.paymentIntents.create(parametrosPrueba(body.caso));
    return respuestaPayments({
      entorno: "sandbox",
      estado: pi.status === "succeeded" ? "aprobado" : "pendiente",
      id: pi.id,
      importe: 5900,
      moneda: "eur",
    });
  } catch (e) {
    if (e instanceof Stripe.errors.StripeCardError)
      return respuestaPayments({
        entorno: "sandbox",
        estado: "rechazado",
        importe: 5900,
        moneda: "eur",
        motivo: "La tarjeta de prueba ha sido rechazada.",
      });
    return respuestaPayments(
      {
        error:
          "No se pudo completar la prueba en el sandbox. No se ha tocado ningún cobro real.",
      },
      502,
    );
  }
}
