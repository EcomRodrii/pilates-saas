import { test } from "node:test";
import assert from "node:assert/strict";
import { crearPagoPrueba } from "./pago-prueba.ts";

function dobles(plan: { nombre: string; precio: number } | null) {
  const altas: Record<string, unknown>[] = [];
  const sesiones: { metadata: Record<string, string>; importe: number }[] = [];
  const lectura = { eq: () => lectura, maybeSingle: async () => ({ data: plan, error: null }) };
  const admin = {
    from: (tabla: string) => ({
      select: () => lectura,
      insert: async (f: Record<string, unknown>) => (altas.push({ tabla, ...f }), { error: null }),
    }),
  } as never;
  const stripe = {
    checkout: { sessions: { create: async (p: any) => {
      sesiones.push({ metadata: p.payment_intent_data.metadata, importe: p.line_items[0].price_data.unit_amount });
      return { url: "https://checkout.stripe.test/x", livemode: false };
    } } },
  } as never;
  return { admin, stripe, altas, sesiones };
}

test("el pago de prueba usa el precio de la tarifa y solo crea un pedido de prueba", async () => {
  const d = dobles({ nombre: "Mix 4", precio: 69 });
  const r = await crearPagoPrueba(d.admin, d.stripe, { studioId: "s1", planId: "p1", base: "https://x" });
  assert.ok(r.ok);
  assert.deepEqual(d.altas.map((a) => a.tabla), ["pagos_prueba_pedidos"]);
  assert.equal(d.sesiones[0].importe, 6900);
  assert.equal(d.sesiones[0].metadata.tentarePedidoPrueba, d.altas[0].id);
  assert.equal(d.sesiones[0].metadata.tentareStudioId, "s1");
});

test("una tarifa de otro estudio no abre nada", async () => {
  const d = dobles(null);
  const r = await crearPagoPrueba(d.admin, d.stripe, { studioId: "s1", planId: "ajena", base: "https://x" });
  assert.equal(r.ok, false);
  assert.deepEqual([d.altas, d.sesiones], [[], []]);
});
