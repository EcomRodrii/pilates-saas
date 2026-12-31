import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientesDeSusPagos, supresionConEvidencia, unirPendientes, type DepsClientesStripe } from './clientes-stripe-socia.ts';
import type { TerceroPendiente } from './terceros-supresion.ts';

const noExiste = () => Object.assign(new Error('no such'), { code: 'resource_missing' });

/** Base y Stripe simulados: dos cuentas conectadas ficticias, con los pagos repartidos. */
function deps(pagos: string[], cuentas: Record<string, Record<string, string | null>>, fallan: string[] = []): DepsClientesStripe {
  return {
    paginasDePagos: [async (desde, hasta) => pagos.slice(desde, hasta + 1)],
    async clienteDelPago(pago, cuenta) {
      if (fallan.includes(pago)) throw new Error('timeout');
      if (!(pago in (cuentas[cuenta] ?? {}))) throw noExiste();
      return cuentas[cuenta][pago];
    },
  };
}
const estudio = { acct_actual: { pi_1: 'cus_a', pi_2: 'cus_b', pi_3: 'cus_b', pi_4: null }, acct_antes: { pi_5: 'cus_c' } };
const CUENTAS = ['acct_actual', 'acct_antes'];

test('encuentra TODOS sus clientes, paginando, en la cuenta actual y la anterior, sin repetir', async () => {
  const r = await clientesDeSusPagos(deps(['pi_1', 'pi_2', 'pi_3', 'pi_4', 'pi_5'], estudio), CUENTAS, 2);
  assert.deepEqual(r.clientes.map(c => `${c.ref}@${c.cuenta}`).sort(), ['cus_a@acct_actual', 'cus_b@acct_actual', 'cus_c@acct_antes']);
  assert.equal(r.sinComprobar, null);
});

test('solo mira sus pagos: el cliente de otra persona no aparece', async () => {
  const r = await clientesDeSusPagos(deps(['pi_1'], { acct_actual: { pi_1: 'cus_a', pi_de_otra: 'cus_ajeno' } }), CUENTAS);
  assert.deepEqual(r.clientes.map(c => c.ref), ['cus_a']);
});

test('un fallo, un pago que no aparece o un listado ilegible nunca se dan por comprobados', async () => {
  const cortado = await clientesDeSusPagos(deps(['pi_1', 'pi_2'], estudio, ['pi_2']), CUENTAS);
  assert.deepEqual(cortado.clientes.map(c => c.ref), ['cus_a']);
  assert.match(cortado.sinComprobar!, /1 de sus pagos/);
  assert.ok((await clientesDeSusPagos(deps(['pi_x'], estudio), CUENTAS)).sinComprobar);
  const roto = { ...deps([], estudio), paginasDePagos: [async (): Promise<string[]> => { throw new Error('bd'); }] };
  assert.ok((await clientesDeSusPagos(roto, CUENTAS)).sinComprobar);
});

test('lo anotado antes no se pierde al volver a anotar', () => {
  const p = (ref: string, cuenta: string | null): TerceroPendiente => ({ tercero: 'stripe_customer', ref, cuenta, motivo: 'm', en: 'e' });
  const union = unirPendientes([p('cus_a', 'acct_actual')], [p('cus_a', null), p('cus_b', null)]);
  assert.deepEqual(union.map(x => `${x.ref}:${x.cuenta}`).sort(), ['cus_a:acct_actual', 'cus_b:null']);
});

test('una lista vacía antigua no es evidencia: hace falta supresión, comprobación y nada pendiente', () => {
  const bien = { ejecutada_en: 'e', terceros_verificados_en: 'v', terceros_pendientes: [] };
  assert.ok(supresionConEvidencia(bien));
  for (const fila of [null, { ...bien, ejecutada_en: null }, { ...bien, terceros_verificados_en: null }, { ...bien, terceros_pendientes: [{}] }]) {
    assert.ok(!supresionConEvidencia(fila));
  }
});
