import test from 'node:test';
import assert from 'node:assert/strict';
import { anotarPagoPendiente, conLaPrimeraFactura, decidirCompletarPago, pendienteTerminado, primerPagoSinConfirmar } from './pago-pendiente.ts';

const sub = (status: string, factura: unknown) => ({ status, latest_invoice: factura }) as never;

test('solo la PRIMERA factura sin cobrar deja la suscripción sin activar', () => {
  assert.equal(primerPagoSinConfirmar(sub('incomplete', { billing_reason: 'subscription_create', status: 'open' })), true);
  // Un adeudo en curso figura `active` con la factura abierta.
  assert.equal(primerPagoSinConfirmar(sub('active', { billing_reason: 'subscription_create', status: 'open' })), true);
  assert.equal(primerPagoSinConfirmar(sub('active', { billing_reason: 'subscription_create', status: 'paid' })), false);
  assert.equal(primerPagoSinConfirmar(sub('past_due', { billing_reason: 'subscription_cycle', status: 'open' })), false);
  assert.equal(primerPagoSinConfirmar(sub('incomplete', 'in_1')), true);
  assert.equal(pendienteTerminado('incomplete_expired'), true);
  assert.equal(pendienteTerminado('incomplete'), false);
});

test('anulada o incobrable no da plan, salvo concesión expresa; importe 0 llega cobrado', () => {
  for (const status of ['void', 'uncollectible']) {
    const f = { billing_reason: 'subscription_create', status };
    assert.equal(primerPagoSinConfirmar(sub('active', f)), true);
    assert.equal(primerPagoSinConfirmar({ status: 'active', latest_invoice: f, metadata: { activarSinCobro: 'si' } } as never), false);
    assert.equal(primerPagoSinConfirmar({ status: 'canceled', latest_invoice: f, metadata: { activarSinCobro: 'si' } } as never), true);
  }
  assert.equal(primerPagoSinConfirmar(sub('active', { billing_reason: 'subscription_create', status: 'paid', amount_due: 0 })), false);
});

// Las dos tablas en memoria, con los filtros que usa el código.
function bd(fila: Record<string, unknown>, antesDeEscribir?: () => void) {
  return {
    from: () => {
      const filtros: (() => boolean)[] = [];
      let cambios: Record<string, unknown> | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        update: (c: Record<string, unknown>) => { antesDeEscribir?.(); cambios = c; return q; },
        eq: (k: string, v: unknown) => { filtros.push(() => fila[k] === v); return q; },
        is: (k: string) => { filtros.push(() => fila[k] == null); return q; },
        or: (expr: string) => { const id = expr.split('neq.')[1]; filtros.push(() => fila.subscription_id !== id); return q; },
        limit: () => q,
        maybeSingle: async () => ({ data: filtros.every((x) => x()) ? { ...fila } : null, error: null }),
        then: (ok: (r: unknown) => unknown) => {
          const vale = filtros.every((x) => x());
          if (vale && cambios) Object.assign(fila, cambios);
          return Promise.resolve({ data: vale ? [{ ...fila }] : [], error: null }).then(ok);
        },
      };
      return q;
    },
  } as never;
}
const fila = (extra: Record<string, unknown> = {}) => ({ id: 's1', subscription_id: null as string | null, suscripcion_pendiente_id: null as string | null, factura_pendiente_id: null, ...extra });
const nueva = (status = 'incomplete', created = 200) => ({ id: 'sub_n', status, created, customer: 'cus', metadata: { studioId: 's1' }, latest_invoice: 'in_1' }) as never;
const stripeCon = (previa: { status: string; created: number }) => ({ subscriptions: { retrieve: async () => previa } }) as never;

test('anotar: marca sin tocar la suscripción de la fila', async () => {
  const f = fila({ subscription_id: 'sub_vieja' });
  assert.equal(await anotarPagoPendiente(bd(f), stripeCon({ status: 'active', created: 1 }), nueva()), true);
  assert.equal(f.suscripcion_pendiente_id, 'sub_n');
  assert.equal(f.subscription_id, 'sub_vieja');
});

test('anotar: si `invoice.paid` activa entre leer y escribir, no reaparece la marca y se reintenta', async () => {
  const f = fila();
  const db = bd(f, () => { f.subscription_id = 'sub_n'; });
  await assert.rejects(anotarPagoPendiente(db, stripeCon({ status: 'active', created: 1 }), nueva()));
  assert.equal(f.suscripcion_pendiente_id, null);
  // En el reintento Stripe ya la da `active`: es la suya y sigue el flujo normal.
  assert.equal(await anotarPagoPendiente(bd(f), stripeCon({ status: 'active', created: 1 }), nueva('active')), false);
});

test('anotar: un evento tardío de una anterior no pisa la marca de otra más nueva', async () => {
  const f = fila({ suscripcion_pendiente_id: 'sub_otra' });
  await anotarPagoPendiente(bd(f), stripeCon({ status: 'incomplete', created: 300 }), nueva('incomplete', 200));
  assert.equal(f.suscripcion_pendiente_id, 'sub_otra');
  await anotarPagoPendiente(bd(f), stripeCon({ status: 'canceled', created: 300 }), nueva('incomplete', 200));
  assert.equal(f.suscripcion_pendiente_id, 'sub_n');
});

test('completar pago: cobrada sin aplicar no se olvida', () => {
  const pagada = sub('active', { billing_reason: 'subscription_create', status: 'paid' });
  assert.equal(decidirCompletarPago(pagada, false).tipo, 'activando');
  assert.equal(decidirCompletarPago(pagada, true).tipo, 'olvidar');
  assert.equal(decidirCompletarPago(sub('incomplete_expired', null), false).tipo, 'olvidar');
  assert.equal(decidirCompletarPago(sub('active', { billing_reason: 'subscription_create', status: 'void' }), false).tipo, 'anulado');
  assert.deepEqual(decidirCompletarPago(sub('incomplete', { billing_reason: 'subscription_create', status: 'open', hosted_invoice_url: 'u' }), false), { tipo: 'pagar', url: 'u' });
});

test('una renovación posterior no activa un alta cuya primera factura se anuló', async () => {
  const f = fila({ suscripcion_pendiente_id: 'sub_n', factura_pendiente_id: 'in_1' });
  const stripe = { invoices: { retrieve: async () => ({ id: 'in_1', billing_reason: 'subscription_create', status: 'uncollectible' }) } } as never;
  const renovada = { id: 'sub_n', status: 'active', latest_invoice: { id: 'in_2', billing_reason: 'subscription_cycle', status: 'open' } } as never;
  assert.equal(primerPagoSinConfirmar(await conLaPrimeraFactura(bd(f), stripe, renovada)), true);
});

test('anotar: una foto `incomplete` atrasada no pisa un alta ya activada', async () => {
  const f = fila({ subscription_id: 'sub_n', subscription_status: 'active' });
  assert.equal(await anotarPagoPendiente(bd(f), stripeCon({ status: 'active', created: 1 }), nueva()), true);
});
