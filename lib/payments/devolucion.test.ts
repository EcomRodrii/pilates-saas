import { test } from "node:test";
import assert from "node:assert/strict";
import {
  solicitarDevolucion,
  leerPeticionDevolucion,
  type SolicitudDevolucion,
  type AlmacenDevoluciones,
} from "./devolucion.ts";
const base = (): SolicitudDevolucion => ({
  operacionId: "12345678-1234-1234-1234-123456789012",
  reciboId: "recibo_ficticio",
  importeCentimos: 1000,
  studioId: "studio_a",
  cuenta: "acct_ficticia",
  pagoId: "pi_ficticio",
  moneda: "eur",
  actorId: "staff_ficticio",
  actorNombre: "Recepción de prueba",
  estado: "preparando",
  refundId: null,
  creadaEn: new Date().toISOString(),
});
function entorno() {
  const filas = new Map<string, SolicitudDevolucion>();
  let llamadas = 0;
  let perderRespuesta = false;
  const almacen: AlmacenDevoluciones = {
    buscar: async (id, studio) => {
      const s = filas.get(id);
      return s?.studioId === studio ? { ...s } : null;
    },
    activa: async (recibo, studio) =>
      [...filas.values()].find(
        (s) =>
          s.reciboId === recibo &&
          s.studioId === studio &&
          ["preparando", "enviando", "pendiente", "incierto"].includes(
            s.estado,
          ),
      ) ?? null,
    insertar: async (s) => {
      if (filas.has(s.operacionId)) return false;
      filas.set(s.operacionId, { ...s });
      return true;
    },
    actualizar: async (id, studio, c) => {
      const s = filas.get(id);
      assert.equal(s?.studioId, studio);
      Object.assign(s!, c);
    },
  };
  const proveedor = {
    disponible: async () => 5900,
    crear: async () => {
      llamadas++;
      if (perderRespuesta) {
        perderRespuesta = false;
        throw new Error("red");
      }
      return { id: "re_ficticio", estado: "confirmada" as const };
    },
    consultar: async () => ({
      id: "re_ficticio",
      estado: "confirmada" as const,
    }),
  };
  return {
    almacen,
    proveedor,
    filas,
    llamadas: () => llamadas,
    perder: () => {
      perderRespuesta = true;
    },
  };
}
test("una devolución parcial conserva autor y no vuelve a llamar al proveedor al reintentarse", async () => {
  const e = entorno(),
    s = base();
  assert.equal(
    (await solicitarDevolucion(e.almacen, e.proveedor, s)).estado,
    "confirmada",
  );
  await solicitarDevolucion(e.almacen, e.proveedor, s);
  assert.equal(e.llamadas(), 1);
  assert.equal(e.filas.get(s.operacionId)?.actorId, s.actorId);
  assert.equal(e.filas.get(s.operacionId)?.importeCentimos, 1000);
});
test("un resultado incierto bloquea otra operación y permite recuperar la misma", async () => {
  const e = entorno(),
    s = base();
  e.perder();
  await assert.rejects(solicitarDevolucion(e.almacen, e.proveedor, s));
  assert.equal(e.filas.get(s.operacionId)?.estado, "incierto");
  await assert.rejects(
    solicitarDevolucion(e.almacen, e.proveedor, {
      ...s,
      operacionId: "22345678-1234-1234-1234-123456789012",
    }),
  );
  await solicitarDevolucion(e.almacen, e.proveedor, s);
  assert.equal(e.llamadas(), 2);
});
test("no reutiliza una operación para cambiar el importe", async () => {
  const e = entorno(),
    s = base();
  await solicitarDevolucion(e.almacen, e.proveedor, s);
  await assert.rejects(
    solicitarDevolucion(e.almacen, e.proveedor, {
      ...s,
      importeCentimos: 2000,
    }),
  );
  assert.equal(e.llamadas(), 1);
});
test("un importe superior al disponible no llega a Stripe", async () => {
  const e = entorno();
  await assert.rejects(
    solicitarDevolucion(e.almacen, e.proveedor, {
      ...base(),
      importeCentimos: 6000,
    }),
  );
  assert.equal(e.llamadas(), 0);
});
test("una operación incierta de más de 23h no recrea la devolución", async () => {
  const e = entorno(),
    s = {
      ...base(),
      estado: "incierto" as const,
      creadaEn: new Date(Date.now() - 24 * 3600000).toISOString(),
    };
  e.filas.set(s.operacionId, s);
  await assert.rejects(solicitarDevolucion(e.almacen, e.proveedor, s));
  assert.equal(e.llamadas(), 0);
});
test("el almacén no entrega solicitudes de otro estudio", async () => {
  const e = entorno(),
    s = base();
  e.filas.set(s.operacionId, s);
  assert.equal(await e.almacen.buscar(s.operacionId, "studio_b"), null);
});
test("rechaza céntimos fraccionarios, negativos o payload sin identificador", () => {
  for (const importeCentimos of [1.1, -1, 0, Infinity])
    assert.equal(leerPeticionDevolucion({ ...base(), importeCentimos }), null);
  assert.equal(leerPeticionDevolucion({ importeCentimos: 100 }), null);
});
