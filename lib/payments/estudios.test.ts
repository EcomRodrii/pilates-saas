import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentsActivo } from "./estudios.ts";

test("Tentare Payments solo está encendido en Pilates Boutique", () => {
  assert.equal(paymentsActivo("studio-1"), true);
  for (const id of ["studio-2", "studio-10", "studio-test", "", null, undefined]) assert.equal(paymentsActivo(id), false, String(id));
});
