import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decidirDevolucionStripe, devueltoEnLineas, devueltoEnStripe, firmaDevolucion, comprobarReembolso } from './conciliar-devolucion-stripe.ts';

const lineas = [{ lineaId: 'b', cantidad: 1 }, { lineaId: 'a', cantidad: 2 }];
const firma = firmaDevolucion(0, lineas);
const r = (amount: number, status = 'succeeded', f: string | null = firma) =>
  ({ amount, currency: 'eur', status, metadata: (f ? { firma: f, studioId: 'e1', ventaId: 'v1' } : {}) as Record<string, string> });
const decidir = (reembolsos: ReturnType<typeof r>[], p: Partial<{ enLineas: number; enVenta: number; pedido: number }> = {}) =>
  decidirDevolucionStripe({ reembolsos, enLineas: 0, enVenta: 0, pedido: 500, firma, studioId: 'e1', ventaId: 'v1', ...p });

test('el libro de líneas redondea como la base: la última unidad se lleva el resto', () => {
  assert.equal(devueltoEnLineas([{ total: '10.00', cantidad: 3, devuelta_cantidad: 2 }]), 666);
  assert.equal(devueltoEnLineas([{ total: '10.00', cantidad: 3, devuelta_cantidad: 3 }, { total: 5, cantidad: 1, devuelta_cantidad: 0 }]), 1000);
});

test('la firma no depende del orden y cambia con lo ya apuntado', () => {
  assert.equal(firmaDevolucion(0, [...lineas].reverse()), firma);
  assert.notEqual(firmaDevolucion(500, lineas), firma);
  assert.notEqual(firmaDevolucion(0, null), firma);
});

test('sin nada pendiente de apuntar se devuelve; los reembolsos fallidos o anulados no cuentan', () => {
  assert.deepEqual(decidir([]), { tipo: 'devolver' });
  assert.deepEqual(decidir([r(500, 'failed'), r(500, 'canceled')]), { tipo: 'devolver' });
  assert.deepEqual(decidir([r(300)], { enLineas: 300, enVenta: 300 }), { tipo: 'devolver' });
});

test('un parcial apuntado que luego falló no tapa otro sin apuntar del mismo importe', () => {
  assert.deepEqual(decidir([r(500, 'failed'), r(500, 'succeeded', 'otra')], { enLineas: 500, enVenta: 500 }), { tipo: 'revisar', sinApuntar: 500 });
});

test('reintento de la misma devolución ya confirmada: solo se apunta', () => {
  assert.deepEqual(decidir([r(500)]), { tipo: 'apuntar' });
});

test('sin confirmar (pendiente o estado desconocido) se espera: ni apunte ni otro reembolso, con aviso o sin él', () => {
  for (const estado of ['pending', 'requires_action', 'otro_estado']) {
    for (const enVenta of [0, 500]) assert.deepEqual(decidir([r(500, estado)], { enVenta }), { tipo: 'esperar' });
    assert.deepEqual(decidir([r(300, estado)], { enLineas: 300, enVenta: 300 }), { tipo: 'esperar' }, 'ni para otras líneas');
  }
  assert.deepEqual(decidir([r(500, 'failed')], { enVenta: 500 }), { tipo: 'devolver' }, 'fallido: no es dinero devuelto');
});

test('para apuntar, el reembolso ha de ser de esta venta, de este estudio y en euros', () => {
  for (const malo of [{ studioId: 'e2' }, { ventaId: 'v2' }]) {
    const x = r(500);
    assert.deepEqual(decidir([{ ...x, metadata: { ...x.metadata, ...malo } }]), { tipo: 'revisar', sinApuntar: 500 });
  }
  assert.deepEqual(decidir([{ ...r(500), currency: 'usd' }]), { tipo: 'revisar', sinApuntar: 500 });
});

test('la respuesta de Stripe solo cuenta si está confirmada y es la pedida', () => {
  const bueno = { ...r(500), payment_intent: 'pi_1' };
  const mirar = (cambio: object) => comprobarReembolso({
    reembolso: { ...bueno, ...cambio }, pedido: 500, pago: 'pi_1', studioId: 'e1', ventaId: 'v1',
  });
  assert.equal(mirar({}), 'confirmado');
  assert.equal(mirar({ payment_intent: { id: 'pi_1' } }), 'confirmado');
  assert.equal(mirar({ status: 'pending' }), 'esperar');
  assert.equal(mirar({ status: 'requires_action' }), 'esperar');
  for (const cambio of [{ status: 'failed' }, { status: 'canceled' }, { status: null }, { status: 'raro' }, { amount: 499 },
    { currency: 'usd' }, { payment_intent: 'pi_2' }, { metadata: {} }, { metadata: { studioId: 'e2', ventaId: 'v1' } }]) {
    assert.equal(mirar(cambio), 'revisar', JSON.stringify(cambio));
  }
});

test('la ruta relee el reembolso y no apunta nada sin confirmarlo', () => {
  const ruta = readFileSync(new URL('../../app/api/pos/devolucion/route.ts', import.meta.url), 'utf8');
  const releer = ruta.indexOf('refunds.retrieve(creado.id');
  const corte = ruta.indexOf("if (estado !== 'confirmado')");
  assert.ok(releer > ruta.indexOf('refunds.create(') && corte > releer && ruta.indexOf('const { data: aplicado') > corte);
  assert.match(ruta, /if \(!yaHechos\.includes\(actual\.id\)\)/);
});

test('dinero devuelto que no cuadra con lo pedido no se repite: a revisar', () => {
  const revisar = { tipo: 'revisar', sinApuntar: 500 };
  assert.deepEqual(decidir([r(500, 'succeeded', null)]), revisar, 'hecho desde el panel de Stripe');
  assert.deepEqual(decidir([r(500)], { enVenta: 700 }), revisar, 'el total de la venta no cuadra con esta devolución');
  assert.deepEqual(decidir([r(500)], { pedido: 200 }), revisar, 'se pide otra cosa');
  assert.deepEqual(decidir([r(500, 'succeeded', 'otra')]), revisar, 'otras líneas del mismo importe');
});

test('el aviso de Stripe llegó antes (parcial o total): se apunta, no se devuelve otra vez', () => {
  assert.deepEqual(decidir([r(500)], { enVenta: 500 }), { tipo: 'apuntar' });
  const resto = firmaDevolucion(500, null);
  assert.deepEqual(decidirDevolucionStripe({
    reembolsos: [r(500, 'succeeded', 'primera'), r(500, 'succeeded', resto)], enLineas: 500, enVenta: 1000, pedido: 500, firma: resto, studioId: 'e1', ventaId: 'v1',
  }), { tipo: 'apuntar' });
});

test('los datos enviados a Stripe son los mismos en cada reintento, como la clave', () => {
  const ruta = readFileSync(new URL('../../app/api/pos/devolucion/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /metadata: \{ studioId: sesion\.studioId, ventaId, origen: 'pos_devolucion', firma \},/);
});

test('el total de Stripe solo cuenta lo confirmado; efectivo y SumUp no pasan por él', () => {
  assert.equal(devueltoEnStripe([r(500), r(300, 'pending'), r(500, 'failed'), r(200, 'canceled')]), 500);
  const ruta = readFileSync(new URL('../../app/api/pos/devolucion/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /candadoStripeTomado\s+\? await admin\.rpc\('devolver_venta_pos_stripe'/);
});
