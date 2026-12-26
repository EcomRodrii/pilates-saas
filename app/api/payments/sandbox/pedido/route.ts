import Stripe from "stripe";
import { type NextRequest } from "next/server";
import { contextoPayments, respuestaPayments } from "@/lib/payments/servidor";
import { claveSandbox } from "@/lib/payments/sandbox";
import { crearPagoPrueba } from "@/lib/payments/pago-prueba";

export const dynamic = "force-dynamic";

/** Las tarifas que se pueden probar y los últimos pagos de prueba del estudio. */
export async function GET(req: NextRequest) {
  const ctx = await contextoPayments(req);
  if ("error" in ctx) return ctx.error;
  const [tarifas, pedidos] = await Promise.all([
    ctx.admin.from("planes_tarifa").select("id, nombre, precio").eq("studio_id", ctx.sesion.studioId)
      .eq("activo", true).gt("precio", 0).order("nombre"),
    ctx.admin.from("pagos_prueba_pedidos").select("id, importe_centimos, estado, creado_en")
      .eq("studio_id", ctx.sesion.studioId).order("creado_en", { ascending: false }).limit(5),
  ]);
  if (tarifas.error || pedidos.error) return respuestaPayments({ error: "No se pudieron leer las pruebas" }, 503);
  return respuestaPayments({ tarifas: tarifas.data, pedidos: pedidos.data });
}

export async function POST(req: NextRequest) {
  const ctx = await contextoPayments(req, true);
  if ("error" in ctx) return ctx.error;
  const body = await req.json().catch(() => null);
  if (typeof body?.planId !== "string") return respuestaPayments({ error: "Elige una tarifa." }, 400);
  const { data, error } = await ctx.admin.from("studios").select("pagos_modo_prueba").eq("id", ctx.sesion.studioId).maybeSingle();
  if (error || !data) return respuestaPayments({ error: "No se pudo leer el modo de prueba" }, 503);
  if (data.pagos_modo_prueba !== true) return respuestaPayments({ error: "Activa primero el modo de prueba." }, 409);
  // Solo la clave de prueba dedicada: sin ella no hay pago, nunca se usa la de los cobros reales.
  const clave = claveSandbox();
  if (!clave) return respuestaPayments({ error: "Faltan las claves de prueba de Stripe." }, 503);
  const r = await crearPagoPrueba(ctx.admin, new Stripe(clave, { apiVersion: "2026-06-24.dahlia", timeout: 10000 }), {
    studioId: ctx.sesion.studioId,
    planId: body.planId,
    base: (process.env.NEXT_PUBLIC_APP_URL ?? req.nextUrl.origin).replace(/\/$/, ""),
  });
  return r.ok ? respuestaPayments({ url: r.url }) : respuestaPayments({ error: r.error }, r.status);
}
