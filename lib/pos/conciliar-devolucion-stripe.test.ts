import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirDevolucionStripe, devueltoEnLineas, firmaDevolucion } from './conciliar-devolucion-stripe.ts';

const lineas = [{ lineaId: 'b', cantidad: 1 }, { lineaId: 'a', cantidad: 2 }];
const firma = firmaDevolucion(0, lineas);
const r = (amount: number, status = 'succeeded', f: string | null = firma) => ({ amount, status, metadata: f ? { firma: f } : {} });
const decidir = (reembolsos: ReturnType<typeof r>[], p: Partial<{ enLineas: number; enVenta: number; pedido: number }> = {}) =>
  decidirDevolucionStripe({ reembolsos, enLineas: 0, enVenta: 0, pedido: 500, firma, ...p });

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

test('reintento de la misma devolución ya cobrada: solo se apunta, también si estaba pendiente', () => {
  for (const estado of ['succeeded', 'pending']) assert.deepEqual(decidir([r(500, estado)]), { tipo: 'apuntar' });
});

test('dinero devuelto que no cuadra con lo pedido no se repite: a revisar', () => {
  const revisar = { tipo: 'revisar', sinApuntar: 500 };
  assert.deepEqual(decidir([r(500, 'succeeded', null)]), revisar, 'hecho desde el panel de Stripe');
  assert.deepEqual(decidir([r(500)], { enVenta: 500 }), revisar, 'el aviso de Stripe ya subió el total');
  assert.deepEqual(decidir([r(500)], { pedido: 200 }), revisar, 'se pide otra cosa');
  assert.deepEqual(decidir([r(500, 'succeeded', 'otra')]), revisar, 'otras líneas del mismo importe');
});
