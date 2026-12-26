import { type NextRequest } from "next/server";
import { contextoPayments, respuestaPayments } from "@/lib/payments/servidor";
import { verificarSesionStaff } from "@/lib/auth-server";
import { getSupabaseAdmin } from "@/lib/db/supabase-admin";
import { paymentsActivo } from "@/lib/payments/estudios";
import { clavesPrueba, motivoParaNoActivar } from "@/lib/payments/modo-prueba";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // El aviso del panel lo ve cualquiera del equipo, también sin permiso de cobros: solo dice si está activado.
  if (req.nextUrl.searchParams.get("aviso")) {
    const sesion = await verificarSesionStaff(req);
    const admin = getSupabaseAdmin();
    if (!sesion) return respuestaPayments({ error: "No autorizado" }, 401);
    if (!admin) return respuestaPayments({ error: "Servicio no disponible" }, 503);
    if (!paymentsActivo(sesion.studioId)) return respuestaPayments({ activo: false });
    const { data, error } = await admin.from("studios").select("pagos_modo_prueba").eq("id", sesion.studioId).maybeSingle();
    if (error || !data) return respuestaPayments({ error: "No se pudo leer el modo de prueba" }, 503);
    return respuestaPayments({ activo: data.pagos_modo_prueba === true });
  }
  const ctx = await contextoPayments(req);
  if ("error" in ctx) return ctx.error;
  const { data, error } = await ctx.admin
    .from("studios")
    .select("pagos_modo_prueba")
    .eq("id", ctx.sesion.studioId)
    .maybeSingle();
  if (error || !data) return respuestaPayments({ error: "No se pudo leer el modo de prueba" }, 503);
  return respuestaPayments({
    activo: data.pagos_modo_prueba === true,
    motivo: motivoParaNoActivar(clavesPrueba()),
    puedeCambiar: ctx.sesion.rol === "PROPIETARIO",
  });
}

export async function PUT(req: NextRequest) {
  const ctx = await contextoPayments(req, true);
  if ("error" in ctx) return ctx.error;
  const body = await req.json().catch(() => null);
  if (typeof body?.activo !== "boolean") return respuestaPayments({ error: "Petición no válida" }, 400);
  // Desactivar se puede siempre: es volver a cobrar de verdad.
  const motivo = body.activo ? motivoParaNoActivar(clavesPrueba()) : null;
  if (motivo) return respuestaPayments({ error: motivo }, 409);
  const { data, error } = await ctx.admin
    .from("studios")
    .update({
      pagos_modo_prueba: body.activo,
      pagos_modo_prueba_cambiado_en: new Date().toISOString(),
      pagos_modo_prueba_cambiado_por: ctx.sesion.userId,
    })
    .eq("id", ctx.sesion.studioId)
    .select("id");
  if (error || !data?.length) return respuestaPayments({ error: "No se pudo guardar" }, 503);
  return respuestaPayments({ activo: body.activo });
}
