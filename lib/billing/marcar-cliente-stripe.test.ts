import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marcarClienteDeStripe, ANTIGUEDAD_MAXIMA_S } from './marcar-cliente-stripe.ts';
import { guardarMetodoDeCompra } from './guardar-metodo-de-compra.ts';

const AHORA = 1_800_000_000;

function fakeStripe(cliente: Record<string, unknown> | Error) {
  const marcas: unknown[] = [];
  const stripe = {
    customers: {
      retrieve: async () => { if (cliente instanceof Error) throw cliente; return cliente; },
      update: async (id: string, datos: unknown, opciones: unknown) => { marcas.push([id, datos, opciones]); },
    },
  };
  return { stripe: stripe as never, marcas };
}

const d = { customerId: 'cus_1', socioId: 'soc-1', studioId: 'studio-1', stripeAccount: 'acct_1' };
const nuevo = { created: AHORA - 60, metadata: {} };

test('un cliente nuevo sin marca queda marcado con la ficha y el estudio, en su cuenta', async () => {
  for (const metadata of [{}, { studioId: 'studio-1', socioEmail: 'a@prueba.test' }]) {
    const { stripe, marcas } = fakeStripe({ ...nuevo, metadata });
    assert.equal(await marcarClienteDeStripe(stripe, d, AHORA), true);
    assert.deepEqual(marcas, [['cus_1', { metadata: { socioId: 'soc-1', studioId: 'studio-1' } }, { stripeAccount: 'acct_1' }]]);
  }
});

test('no se toca el que ya tiene dueño, el de otro estudio, el antiguo ni el borrado', async () => {
  for (const cliente of [
    { ...nuevo, metadata: { socioId: 'soc-2', studioId: 'studio-1' } },
    { ...nuevo, metadata: { studioId: 'studio-2' } },
    { ...nuevo, created: AHORA - ANTIGUEDAD_MAXIMA_S - 1 },
    { deleted: true },
  ]) {
    const { stripe, marcas } = fakeStripe(cliente);
    assert.equal(await marcarClienteDeStripe(stripe, d, AHORA), false);
    assert.equal(marcas.length, 0);
  }
});

test('si Stripe falla no lanza', async () => {
  const { stripe } = fakeStripe(new Error('stripe caído'));
  assert.equal(await marcarClienteDeStripe(stripe, d, AHORA), false);
});

test('tras el cobro solo se marca con la identidad demostrada', async () => {
  const admin = { from: () => ({ update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }) } as never;
  const casos = [
    { exigirIdentidadDemostrada: true, socioIdVerificado: 'soc-1', marcado: 1 },
    { exigirIdentidadDemostrada: true, fichaCreada: true, marcado: 1 },
    { exigirIdentidadDemostrada: true, socioIdVerificado: null, marcado: 0 }, // recibo pagado por enlace
    { exigirIdentidadDemostrada: false, marcado: 0 },
    // Cliente reutilizado de la ficha, o pago por un enlace reenviable.
    { exigirIdentidadDemostrada: true, socioIdVerificado: 'soc-1', clienteDeEstaCompra: false, marcado: 0 },
  ];
  for (const { marcado, ...caso } of casos) {
    const { stripe, marcas } = fakeStripe({ created: Date.now() / 1000, metadata: {} });
    await guardarMetodoDeCompra(admin, stripe, {
      studioId: 'studio-1', socioId: 'soc-1', customerId: 'cus_1', stripeAccount: 'acct_1',
      clienteDeEstaCompra: true, ...caso,
    });
    assert.equal(marcas.length, marcado);
  }
});
