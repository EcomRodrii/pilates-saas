import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bloqueoPorModoPrueba, plazoParadoPorPrueba } from "./modo-prueba.ts";

// Ni cobros a alumnas: la suscripción de Tentare, sus packs y los pagos con la clave de prueba de Payments.
const NO_COBRAN_A_ALUMNAS = [/^app\/api\/billing\//, /^lib\/billing\/mi-suscripcion\//, /^lib\/asistente\//, /^app\/api\/payments\/sandbox\//, /stripe-mock-arnes/, /^lib\/payments\/pago-prueba\.ts$/];

function ficheros(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return ficheros(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
  });
}

test("todo fichero que abre un cobro a una alumna mira el modo de prueba", () => {
  const cobran = [...ficheros("app"), ...ficheros("lib")].filter(
    (f) => /(paymentIntents|checkout\.sessions)\.create\(/.test(readFileSync(f, "utf8")) && !NO_COBRAN_A_ALUMNAS.some((r) => r.test(f)),
  );
  assert.ok(cobran.length >= 7, cobran.join(", "));
  const sinMirar = cobran.filter((f) => !/bloqueoPorModoPrueba|pagos_modo_prueba/.test(readFileSync(f, "utf8")));
  // El datáfono se corta en la puerta de empezar un cobro (Stripe y SumUp), no en el contexto que también usan
  // las devoluciones y la consulta de un cobro ya empezado.
  assert.deepEqual(sinMirar, ["lib/pos/terminal.ts"]);
  const puerta = readFileSync("lib/pos/cobro-del-estudio.ts", "utf8").split("export async function prepararCobroNuevo")[1];
  assert.ok(puerta.split("export async function")[0].includes("bloqueoPorModoPrueba"));
});

test("con el modo activado, o sin poder leerlo, no se cobra", async () => {
  const si = () => true;
  const admin = (respuesta: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => respuesta }) }) }) }) as never;
  assert.equal(await bloqueoPorModoPrueba(admin({ data: { pagos_modo_prueba: false }, error: null }), "s", si), null);
  assert.ok(await bloqueoPorModoPrueba(admin({ data: { pagos_modo_prueba: true }, error: null }), "s", si));
  assert.ok(await bloqueoPorModoPrueba(admin({ data: null, error: { message: "caída" } }), "s", si));
  assert.equal(await bloqueoPorModoPrueba(admin({ data: null, error: { code: "42703" } }), "s", si), null);
});

// Estos dos no abren el cobro con Stripe, así que el barrido de arriba no los ve.
test("tampoco se crea una renovación pendiente ni se entrega un pago por confirmar", () => {
  for (const f of ["app/api/public/renovar-plan/route.ts", "app/api/public/recibo/confirmar-pago/route.ts"])
    assert.ok(readFileSync(f, "utf8").includes("await bloqueoPorModoPrueba("), f);
});

test("el plazo de un pago por confirmar se para con el modo y vuelve entero al apagarlo", async () => {
  const admin = (data: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error: null }) }) }) }) }) as never;
  const parado = (activo: boolean, cambiado: string | null) =>
    plazoParadoPorPrueba(admin({ pagos_modo_prueba: activo, pagos_modo_prueba_cambiado_en: cambiado }), "s", "2026-12-26T10:00:00Z", () => true);
  assert.equal(await parado(true, "2026-12-01T00:00:00Z"), true);
  assert.equal(await parado(false, "2026-12-25T00:00:00Z"), true);
  assert.equal(await parado(false, "2026-12-01T00:00:00Z"), false);
  assert.equal(await parado(false, null), false);
});
