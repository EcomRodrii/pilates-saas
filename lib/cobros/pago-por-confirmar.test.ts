import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cerrarPagoOnlineDelRecibo } from './antes-de-cobrar-a-mano-servidor.ts';

const admin = (data: unknown, error: unknown = null) => {
  const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data, error }) };
  return { from: () => q } as never;
};
const espera = { stripe_payment_intent_id: 'pi_1', confirmacion_pendiente_desde: 'A' };
const cerrar = (db: never, stripe: unknown) => cerrarPagoOnlineDelRecibo(db, { studioId: 's1', reciboId: 'r1' }, null, async () => stripe as never);

test('con un pago por confirmar y sin cuenta conectada no se cobra por otra vía', async () => {
  const r = await cerrar(admin(espera), { tipo: 'sin-cuenta' });
  assert.equal(r.ok, false);
});

test('sin poder leer la espera tampoco', async () => {
  const r = await cerrar(admin(null, { message: '504' }), { tipo: 'sin-cuenta' });
  assert.deepEqual([r.ok, !r.ok && r.motivo], [false, 'SIN_LEER']);
});
