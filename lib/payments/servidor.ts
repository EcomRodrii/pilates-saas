import "server-only";
import Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { verificarSesionStaff } from "@/lib/auth-server";
import { getSupabaseAdmin } from "@/lib/db/supabase-admin";
import { puedeVerFinanzas } from "@/lib/permisos-reglas";
import { comprobarModoStripe, modoDeClave } from "@/lib/billing/modo-stripe";
import { enforceRateLimit } from "@/lib/rate-limit";
import { paymentsActivo } from "@/lib/payments/estudios";

export async function contextoPayments(req: NextRequest, propietario = false) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion)
    return {
      error: NextResponse.json({ error: "No autorizado" }, { status: 401 }),
    } as const;
  if (
    !puedeVerFinanzas(sesion.rol) ||
    (propietario && sesion.rol !== "PROPIETARIO")
  )
    return {
      error: NextResponse.json(
        { error: "Tu rol no puede realizar esta operación" },
        { status: 403 },
      ),
    } as const;
  // Antes que nada con efectos: un estudio sin Payments no lee ni mueve dinero por aquí.
  if (!paymentsActivo(sesion.studioId))
    return {
      error: NextResponse.json(
        { error: "Tentare Payments no está activado en este estudio" },
        { status: 403 },
      ),
    } as const;
  const limitado = await enforceRateLimit(req, "tentare-payments", {
    max: 40,
    windowSeconds: 60,
  });
  if (limitado) return { error: limitado } as const;
  const admin = getSupabaseAdmin();
  if (!admin)
    return {
      error: NextResponse.json(
        { error: "Servicio no disponible" },
        { status: 503 },
      ),
    } as const;
  return { sesion, admin } as const;
}
export function clientePayments() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (
    modoDeClave(key) === "sin-configurar" ||
    !comprobarModoStripe().puedeCobrar
  )
    throw new Error("Stripe no está disponible en este entorno.");
  return new Stripe(key!, {
    apiVersion: "2026-06-24.dahlia",
    maxNetworkRetries: 1,
    timeout: 10000,
  });
}
export function respuestaPayments(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
