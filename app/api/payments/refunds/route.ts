import { type NextRequest } from "next/server";
import { puedeMoverDinero } from "@/lib/permisos-reglas";
import {
  contextoPayments,
  clientePayments,
  respuestaPayments,
} from "@/lib/payments/servidor";
import {
  leerPeticionDevolucion,
  solicitarDevolucion,
  DevolucionBloqueada,
} from "@/lib/payments/devolucion";
import {
  almacenDevoluciones,
  proveedorDevoluciones,
} from "@/lib/payments/devolucion-servidor";
import { evaluarReembolso } from "@/lib/billing/politica-reembolso";
import { bloqueoPorSuscripcion } from "@/lib/billing/billing-guard";
import { registrarAuditoriaServidor } from "@/lib/auditoria/registrar-servidor";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const ctx = await contextoPayments(req);
  if ("error" in ctx) return ctx.error;
  const { sesion, admin } = ctx;
  if (!puedeMoverDinero(sesion.rol))
    return respuestaPayments(
      { error: "Tu rol no puede devolver dinero." },
      403,
    );
  const body = leerPeticionDevolucion(await req.json().catch(() => null));
  if (!body)
    return respuestaPayments(
      {
        error:
          "Indica el recibo, un importe positivo en céntimos y una operación válida.",
      },
      400,
    );
  const bloqueo = await bloqueoPorSuscripcion(sesion.studioId);
  if (bloqueo) return bloqueo;
  try {
    const [{ data: r, error: er }, { data: studio, error: es }] =
      await Promise.all([
        admin
          .from("recibos")
          .select(
            "id,estado,importe,fecha_cobro,suscripcion_id,entrega_sesiones_despues,stripe_payment_intent_id,socio_id,concepto",
          )
          .eq("id", body.reciboId)
          .eq("studio_id", sesion.studioId)
          .maybeSingle(),
        admin
          .from("studios")
          .select(
            "stripe_account_id,reembolsos_activos,reembolso_plazo_dias,reembolso_solo_sin_usar",
          )
          .eq("id", sesion.studioId)
          .maybeSingle(),
      ]);
    if (er || es)
      return respuestaPayments(
        { error: "No se pudo verificar el recibo." },
        503,
      );
    if (!r)
      return respuestaPayments(
        { error: "Recibo no encontrado en este estudio." },
        404,
      );
    if (
      !studio?.stripe_account_id ||
      !r.stripe_payment_intent_id?.startsWith("pi_")
    )
      return respuestaPayments(
        {
          error:
            "No hay un cobro de Stripe vinculado a este recibo. Un pago manual no se devuelve con Stripe.",
        },
        409,
      );
    const store = almacenDevoluciones(admin),
      previa = await store.buscar(body.operacionId, sesion.studioId);
    let restantes: number | null = null;
    if (r.suscripcion_id) {
      const { data: s, error } = await admin
        .from("suscripciones")
        .select("sesiones_restantes")
        .eq("id", r.suscripcion_id)
        .eq("studio_id", sesion.studioId)
        .maybeSingle();
      if (error)
        return respuestaPayments(
          { error: "No se pudo verificar la cuota o bono." },
          503,
        );
      restantes = s?.sesiones_restantes ?? null;
    }
    // Una solicitud durable anterior se completa, no se reevalúa como una compra nueva.
    if (!previa) {
      const regla = evaluarReembolso(
        {
          activos: studio.reembolsos_activos ?? false,
          plazoDias: studio.reembolso_plazo_dias ?? 14,
          soloSinUsar: studio.reembolso_solo_sin_usar ?? true,
        },
        {
          estado: r.estado,
          importe: Number(r.importe),
          fechaCobro: r.fecha_cobro,
          sesionesAlEntregar: r.entrega_sesiones_despues ?? null,
          sesionesRestantesHoy: restantes,
        },
        new Date(),
      );
      if (!regla.permitido)
        return respuestaPayments({ error: regla.mensaje }, 409);
    }
    const stripe = clientePayments();
    const resultado = await solicitarDevolucion(
      store,
      proveedorDevoluciones(stripe),
      {
        ...body,
        studioId: sesion.studioId,
        cuenta: studio.stripe_account_id,
        pagoId: r.stripe_payment_intent_id,
        moneda: "eur",
        actorId: sesion.userId,
        actorNombre: sesion.nombre,
        estado: "preparando",
        refundId: null,
        creadaEn: new Date().toISOString(),
      },
    );
    if (resultado.refundId)
      await registrarAuditoriaServidor(admin, {
        sesion,
        tabla: "recibos",
        filaId: r.id,
        operacion: "UPDATE",
        socioId: r.socio_id,
        antes: { reembolso_stripe_id: null },
        despues: { reembolso_stripe_id: resultado.refundId },
        contexto: {
          accion: "REEMBOLSO_PEDIDO",
          importe: resultado.importeCentimos / 100,
          estado_stripe: resultado.estado,
        },
      });
    // No escribe importe_devuelto ni entrega/revierte sesiones: lo confirma el webhook existente.
    return respuestaPayments({
      ok: true,
      operacionId: resultado.operacionId,
      estado: resultado.estado,
      refundId: resultado.refundId,
    });
  } catch (e) {
    if (e instanceof DevolucionBloqueada)
      return respuestaPayments({ error: e.message }, e.status);
    return respuestaPayments(
      {
        error:
          "No se pudo confirmar la devolución. Consulta el registro antes de repetirla; conserva esta operación para reintentar.",
      },
      502,
    );
  }
}
