import { type NextRequest } from "next/server";
import { verificarSesionStaff } from "@/lib/auth-server";
import { getSupabaseAdmin } from "@/lib/db/supabase-admin";
import { puedeVerFinanzas } from "@/lib/permisos-reglas";
import { enforceRateLimit } from "@/lib/rate-limit";
import { clientePayments, respuestaPayments } from "@/lib/payments/servidor";

export const dynamic = "force-dynamic";

/**
 * Si la cuenta de Stripe del estudio acepta pagos. Solo lee ese estado: ni movimientos ni importes, y no habilita nada.
 * Es para los estudios fuera de Tentare Payments, donde «conectado» no basta para saber si cobran.
 */
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return respuestaPayments({ error: "No autorizado" }, 401);
  if (!puedeVerFinanzas(sesion.rol)) return respuestaPayments({ error: "Tu rol no puede ver los pagos" }, 403);
  const limitado = await enforceRateLimit(req, "stripe-cuenta-estado", { max: 20, windowSeconds: 60 });
  if (limitado) return limitado;
  const admin = getSupabaseAdmin();
  if (!admin) return respuestaPayments({ error: "Servicio no disponible" }, 503);
  const { data: studio, error } = await admin.from("studios").select("stripe_account_id").eq("id", sesion.studioId).maybeSingle();
  if (error) return respuestaPayments({ error: "No se pudo leer la cuenta del estudio" }, 503);
  if (!studio?.stripe_account_id) return respuestaPayments({ error: "Conecta primero la cuenta del estudio." }, 409);
  try {
    const a = await clientePayments().accounts.retrieve(studio.stripe_account_id);
    return respuestaPayments({
      conectada: true,
      cobrosActivos: a.charges_enabled,
      faltan: [...new Set([...(a.requirements?.currently_due ?? []), ...(a.requirements?.past_due ?? [])])],
      pendienteVerificacion: a.requirements?.pending_verification ?? [],
      motivo: a.requirements?.disabled_reason ?? null,
      // Fuera de Payments no hay modo de prueba: los cobros de estos estudios no se paran nunca por él.
      modoPrueba: false,
    });
  } catch {
    return respuestaPayments({ error: "No se pudo consultar Stripe" }, 502);
  }
}
