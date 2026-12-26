import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bloqueoPorModoPrueba } from "./modo-prueba.ts";

// Ni cobros a alumnas: la suscripción de Tentare, sus packs y el sandbox de Payments.
const NO_COBRAN_A_ALUMNAS = [/^app\/api\/billing\//, /^lib\/billing\/mi-suscripcion\//, /^lib\/asistente\//, /^app\/api\/payments\/sandbox\//, /stripe-mock-arnes/];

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
  assert.deepEqual(sinMirar, []);
});

test("con el modo activado, o sin poder leerlo, no se cobra", async () => {
  const admin = (respuesta: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => respuesta }) }) }) }) as never;
  assert.equal(await bloqueoPorModoPrueba(admin({ data: { pagos_modo_prueba: false }, error: null }), "s"), null);
  assert.ok(await bloqueoPorModoPrueba(admin({ data: { pagos_modo_prueba: true }, error: null }), "s"));
  assert.ok(await bloqueoPorModoPrueba(admin({ data: null, error: { message: "caída" } }), "s"));
});
