import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { anotarEventoPrueba } from "./modo-prueba-webhook.ts";
import { MARCA_SANDBOX } from "./sandbox.ts";

const PEDIDO = { id: "psbx_abcdefgh", studio_id: "s1", importe_centimos: 6900, moneda: "eur", estado: "PENDIENTE" };
const META = { tentarePaymentsSandbox: MARCA_SANDBOX, tentarePedidoPrueba: PEDIDO.id, tentareStudioId: "s1" };

function aviso(extra: { livemode?: boolean; amount?: number; meta?: Record<string, string>; type?: string } = {}) {
  return {
    id: "evt_1", livemode: extra.livemode ?? false, type: extra.type ?? "payment_intent.succeeded",
    data: { object: { amount: extra.amount ?? 6900, currency: "eur", metadata: extra.meta ?? META } },
  } as unknown as Stripe.Event;
}

// Doble de la base: apunta en qué tablas se escribe y respeta la clave (cuenta, evento).
function base() {
  const escritas: string[] = [];
  const vistos = new Set<string>();
  const filtros: Record<string, string> = {};
  const admin = {
    from: (tabla: string) => {
      const lectura = {
        eq: (col: string, v: string) => ((filtros[col] = v), lectura),
        maybeSingle: async () => ({ data: filtros.id === PEDIDO.id && filtros.studio_id === PEDIDO.studio_id ? PEDIDO : null, error: null }),
      };
      return {
        select: () => lectura,
        update: () => (escritas.push(tabla), { eq: () => ({ neq: async () => ({ error: null }) }) }),
        insert: async (f: { cuenta: string; evento_id: string }) => {
          escritas.push(tabla);
          const k = `${f.cuenta}:${f.evento_id}`;
          if (vistos.has(k)) return { error: { code: "23505" } };
          vistos.add(k);
          return { error: null };
        },
      };
    },
  } as never;
  return { admin, escritas };
}

test("un aviso válido solo escribe en las tablas de prueba, y repetido se reconoce", async () => {
  const { admin, escritas } = base();
  assert.equal((await anotarEventoPrueba(admin, aviso())).status, 200);
  assert.equal((await anotarEventoPrueba(admin, aviso())).body.repetido, true);
  assert.ok(escritas.every((t) => t.startsWith("pagos_prueba_")), escritas.join());
});

test("en vivo, de otro estudio, con otro importe o sin pedido: no escribe nada", async () => {
  const { admin, escritas } = base();
  assert.equal((await anotarEventoPrueba(admin, aviso({ livemode: true }))).status, 400);
  assert.equal((await anotarEventoPrueba(admin, aviso({ meta: { ...META, tentareStudioId: "s2" } }))).status, 422);
  assert.equal((await anotarEventoPrueba(admin, aviso({ amount: 1 }))).status, 422);
  assert.equal((await anotarEventoPrueba(admin, aviso({ meta: { tentarePaymentsSandbox: MARCA_SANDBOX } }))).body.ignorado, true);
  assert.equal((await anotarEventoPrueba(admin, aviso({ type: "charge.refunded" }))).body.ignorado, true);
  assert.deepEqual(escritas, []);
});

test("sin secreto o sin firma válida el webhook rechaza", async () => {
  const { POST } = await import("../../app/api/payments/sandbox/webhook/route.ts");
  const peticion = (firma: string) => new Request("http://x/api", { method: "POST", body: "{}", headers: { "stripe-signature": firma } });
  delete process.env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET;
  assert.equal((await POST(peticion("t=1,v1=x"))).status, 503);
  process.env.STRIPE_PAYMENTS_SANDBOX_WEBHOOK_SECRET = "whsec_de_test";
  assert.equal((await POST(peticion(""))).status, 400);
  assert.equal((await POST(peticion("t=1,v1=x"))).status, 400);
});
