import { type NextRequest } from "next/server";
import {
  contextoPayments,
  clientePayments,
  respuestaPayments,
} from "@/lib/payments/servidor";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const ctx = await contextoPayments(req, true);
  if ("error" in ctx) return ctx.error;
  const { admin, sesion } = ctx;
  const body = await req.json().catch(() => null),
    tipo = body?.tipo;
  if (tipo !== "account-onboarding" && tipo !== "account-management")
    return respuestaPayments({ error: "Acción no válida" }, 400);
  const { data: s, error } = await admin
    .from("studios")
    .select("stripe_account_id")
    .eq("id", sesion.studioId)
    .maybeSingle();
  if (error || !s?.stripe_account_id)
    return respuestaPayments(
      { error: "Conecta primero la cuenta del estudio." },
      409,
    );
  try {
    const stripe = clientePayments();
    const r = await stripe.accountSessions.create({
      account: s.stripe_account_id,
      components:
        tipo === "account-onboarding"
          ? { account_onboarding: { enabled: true } }
          : {
              account_management: {
                enabled: true,
                features: {
                  external_account_collection: true,
                  disable_stripe_user_authentication: false,
                },
              },
            },
    });
    return respuestaPayments({ clientSecret: r.client_secret });
  } catch {
    return respuestaPayments(
      {
        error:
          "Stripe no ha podido abrir este trámite integrado. Puedes continuarlo de forma segura en tu cuenta de Stripe.",
      },
      502,
    );
  }
}
