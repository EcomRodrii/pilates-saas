import test from 'node:test';
import assert from 'node:assert/strict';
import { devolucionDelPago, type ReembolsosStripe } from './devolucion-del-pago.ts';
import { salidaDeCadenaLarga } from './sesion-checkout.ts';
import { cerrarCobrosAnterioresDeCuota } from './cuota-un-solo-cobro.ts';

const con = (data: { status: string; amount: number }[]): ReembolsosStripe => ({ refunds: { list: async () => ({ data }) } });
const sesion = { payment_intent: 'pi_1', amount_total: 1500 };

test('solo está devuelta con reembolsos hechos que cubren todo', async () => {
  const de = (data: { status: string; amount: number }[]) => devolucionDelPago(con(data), 'acct', sesion);
  assert.equal(await de([{ status: 'succeeded', amount: 1000 }, { status: 'succeeded', amount: 500 }]), 'devuelto');
  assert.equal(await de([{ status: 'succeeded', amount: 1000 }, { status: 'pending', amount: 500 }]), 'no-se-sabe');
  assert.equal(await de([{ status: 'succeeded', amount: 500 }]), 'vigente');
  assert.equal(await de([{ status: 'failed', amount: 1500 }]), 'vigente');
  assert.equal(await de([]), 'vigente');
  assert.equal(await devolucionDelPago({ refunds: { list: async () => { throw new Error('caída'); } } }, 'acct', sesion), 'no-se-sabe');
});

test('con más sesiones cerradas que vueltas, la devuelta cambia la clave y no cuenta como pagada', async () => {
  const compra = { studioId: 's', sesionId: 'c', planId: 'p', socioId: 'so', correo: null, clave: 'k' };
  const metadata = { studioId: 's', sesionId: 'c', planId: 'p', socioId: 'so' };
  const listar = (pagadas: string[]) => async function* (f: { status: string }) {
    for (const id of f.status === 'expired' ? ['cs_cerrada'] : pagadas) yield { id, metadata };
  };
  const antes = await salidaDeCadenaLarga(listar([]), compra, 0, async () => 'devuelto');
  const despues = await salidaDeCadenaLarga(listar(['cs_devuelta']), compra, 0, async () => 'devuelto');
  assert.ok(antes && 'clave' in antes && despues && 'clave' in despues);
  assert.notEqual(despues.clave, antes.clave);
  assert.ok((await salidaDeCadenaLarga(listar(['cs_devuelta']), compra, 0))?.hasOwnProperty('pagada'), 'sin mirar devoluciones, como siempre');
  await assert.rejects(salidaDeCadenaLarga(listar(['cs_dudosa']), compra, 0, async () => 'no-se-sabe'));
});

test('bono o cuota pagado sin entregar y ya devuelto: no corta la compra siguiente', async () => {
  const pagada = { id: 'cs_1', payment_status: 'paid', metadata: { studioId: 's', planId: 'p', socioId: 'so' } };
  const sesiones = { list: async function* (f: { status: string }) { if (f.status === 'complete') yield pagada; }, expire: async () => null, retrieve: async () => pagada };
  // Sin recibo y sin cobros de la app: cualquier lectura sale vacía.
  const consulta: Record<string, unknown> = { then: (r: (v: unknown) => void) => r({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) };
  for (const m of ['select', 'eq', 'in', 'ilike', 'is', 'limit', 'gte']) consulta[m] = () => consulta;
  const previo = (d?: 'devuelto' | 'vigente' | 'no-se-sabe') => cerrarCobrosAnterioresDeCuota(
    sesiones as never, { from: () => consulta } as never,
    { cuenta: 'acct', studioId: 's', planId: 'p', socioId: 'so', emailVerificado: null, app: {} as never, cobroActual: null, ...(d ? { devolucion: async () => d } : {}) },
  );
  assert.equal(await previo('devuelto'), 'libre');
  assert.equal(await previo('vigente'), 'ya-pagada');
  assert.equal(await previo(), 'ya-pagada');
  assert.equal(await previo('no-se-sabe'), 'no-se-sabe');
});
