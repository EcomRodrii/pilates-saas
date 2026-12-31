import { type NextRequest } from "next/server";
import { filtrarConservacion } from "@/lib/socios/conservacion-acceso";
import {
  contextoPayments,
  clientePayments,
  respuestaPayments,
} from "@/lib/payments/servidor";
import {
  leerTransacciones,
  leerIngresos,
  leerDesglose,
  ingresoDeMovimiento,
} from "@/lib/payments/lectura";
import { transaccionStripe, type ReciboPayments } from "@/lib/payments/modelo";
import { claveSandbox } from "@/lib/payments/sandbox";
import { datosDeCuenta } from "@/lib/payments/estado-cuenta";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: NextRequest) {
  const ctx = await contextoPayments(req);
  if ("error" in ctx) return ctx.error;
  const { sesion, admin } = ctx,
    q = req.nextUrl.searchParams;
  const { data: studio, error } = await admin
    .from("studios")
    .select("stripe_account_id, pagos_modo_prueba")
    .eq("id", sesion.studioId)
    .maybeSingle();
  if (error)
    return respuestaPayments(
      { error: "No se pudo leer la cuenta del estudio" },
      503,
    );
  const cuenta = studio?.stripe_account_id as string | null;
  let stripe: ReturnType<typeof clientePayments> | null = null;
  try {
    stripe = clientePayments();
  } catch {
    /* Los registros manuales no dependen de Stripe. */
  }
  try {
    if (q.get("section") === "config") {
      if (!cuenta)
        return respuestaPayments({
          conectada: false,
          cobrosActivos: false,
          ingresosActivos: false,
          faltan: [],
          pendienteVerificacion: [],
          motivo: null,
          metodos: [],
          puedeConfigurar: sesion.rol === "PROPIETARIO",
          sandboxDisponible: !!claveSandbox(),
          modoPrueba: studio?.pagos_modo_prueba === true,
        });
      if (!stripe)
        return respuestaPayments(
          { error: "No se puede consultar Stripe en este entorno." },
          503,
        );
      const a = await stripe.accounts.retrieve(cuenta);
      return respuestaPayments({
        conectada: true,
        modoPrueba: studio?.pagos_modo_prueba === true,
        ...datosDeCuenta(a),
        ingresosActivos: a.payouts_enabled,
        metodos: [
          {
            nombre: "Tarjeta",
            estado: a.capabilities?.card_payments ?? "inactive",
          },
          {
            nombre: "Bizum",
            estado: a.capabilities?.bizum_payments ?? "inactive",
          },
          {
            nombre: "Adeudo SEPA",
            estado: a.capabilities?.sepa_debit_payments ?? "inactive",
          },
        ],
        puedeConfigurar: sesion.rol === "PROPIETARIO",
        sandboxDisponible: !!claveSandbox(),
      });
    }
    if (q.get("section") === "ingresos") {
      if (!cuenta || !stripe)
        return respuestaPayments(
          { error: "Conecta Stripe para consultar los ingresos al banco." },
          409,
        );
      const payout = q.get("payout");
      if (payout) {
        if (!/^po_[A-Za-z0-9]+$/.test(payout))
          return respuestaPayments({ error: "Ingreso no válido" }, 400);
        const p = await stripe.payouts.retrieve(
          payout,
          {},
          { stripeAccount: cuenta },
        );
        return respuestaPayments(await leerDesglose(stripe, cuenta, p));
      }
      const after = q.get("after") ?? undefined;
      if (after && !/^po_[A-Za-z0-9]+$/.test(after))
        return respuestaPayments({ error: "Página no válida" }, 400);
      return respuestaPayments(await leerIngresos(stripe, cuenta, after));
    }
    const pago = q.get("pago");
    if (pago) {
      if (!cuenta || !stripe || !/^pi_[A-Za-z0-9]+$/.test(pago))
        return respuestaPayments({ error: "Cobro no disponible" }, 404);
      const pi = await stripe.paymentIntents.retrieve(
        pago,
        { expand: ["latest_charge.balance_transaction"] },
        { stripeAccount: cuenta },
      );
      const { data: recibo, error: e } = await admin
        .from("recibos")
        .select(
          "id,studio_id,socio_id,concepto,importe,estado,fecha_cobro,stripe_payment_intent_id,importe_devuelto",
        )
        .eq("studio_id", sesion.studioId)
        .eq("stripe_payment_intent_id", pi.id)
        .maybeSingle();
      if (e) throw new Error("No se pudo leer el recibo");
      // Documento fiscal retenido: solo para sus roles (apagado, no filtra).
      const [r = null] = recibo ? await filtrarConservacion(admin, sesion.studioId, "recibos", [recibo], sesion.rol) : [];
      let cliente = "Cliente sin vincular";
      if (r?.socio_id) {
        const { data: s } = await admin
          .from("socios")
          .select("nombre,apellidos")
          .eq("studio_id", sesion.studioId)
          .eq("id", r.socio_id)
          .maybeSingle();
        if (s) cliente = [s.nombre, s.apellidos].filter(Boolean).join(" ");
      }
      const t = transaccionStripe(
        pi,
        r as unknown as ReciboPayments | null,
        cliente,
      );
      const vinculo = await ingresoDeMovimiento(stripe, cuenta, t.movimientoId);
      const { data: solicitudes, error: errSolicitudes } = r
        ? await admin
            .from("payments_devoluciones")
            .select(
              "id,importe_centimos,estado,actor_id,creado_en,stripe_refund_id",
            )
            .eq("studio_id", sesion.studioId)
            .eq("recibo_id", r.id)
            .order("creado_en", { ascending: false })
        : { data: [], error: null };
      const refunds = await stripe.refunds.list(
        { payment_intent: pi.id, limit: 100 },
        { stripeAccount: cuenta },
      );
      const devoluciones = refunds.data.map((d) => ({
        id: d.id,
        importe: d.amount,
        estado:
          d.status === "succeeded"
            ? "confirmada"
            : d.status === "failed"
              ? "fallida"
              : d.status === "canceled"
                ? "cancelada"
                : "pendiente",
      }));
      const autores = [...new Set((solicitudes ?? []).map((s) => s.actor_id))];
      const { data: equipo } = autores.length
        ? await admin
            .from("instructores")
            .select("auth_user_id,nombre")
            .eq("studio_id", sesion.studioId)
            .in("auth_user_id", autores)
        : { data: [] };
      const nombresAutores = new Map(
        (equipo ?? []).map((p) => [p.auth_user_id, p.nombre]),
      );
      return respuestaPayments({
        transaccion: t,
        ...vinculo,
        devoluciones,
        solicitudes: (solicitudes ?? []).map((s) => ({
          ...s,
          estado:
            devoluciones.find((d) => d.id === s.stripe_refund_id)?.estado ??
            s.estado,
          actor_nombre:
            s.actor_id === sesion.userId
              ? sesion.nombre
              : (nombresAutores.get(s.actor_id) ?? `Usuario ${s.actor_id}`),
        })),
        avisoSolicitudes: errSolicitudes
          ? "No se pudo consultar el registro de devoluciones."
          : null,
      });
    }
    const stripeAfter = q.get("stripeAfter") ?? undefined,
      offset = Number(q.get("manualOffset") ?? 0);
    if (
      (stripeAfter &&
        stripeAfter !== "fin" &&
        !/^pi_[A-Za-z0-9]+$/.test(stripeAfter)) ||
      !Number.isInteger(offset) ||
      offset < -1 ||
      offset > 100000
    )
      return respuestaPayments({ error: "Página no válida" }, 400);
    return respuestaPayments(
      await leerTransacciones(admin, stripe, sesion.studioId, cuenta ?? null, {
        stripeAfter,
        manualOffset: offset,
      }),
    );
  } catch {
    return respuestaPayments(
      {
        error:
          "No se pudo consultar Payments. Reintenta; no se ha modificado ningún cobro.",
      },
      502,
    );
  }
}
