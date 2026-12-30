// I-079: recibo SEPA devuelto después de cobrado. Un aviso, una vez, y nada más.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarSepaDevuelto, type AvisoSepa } from './sepa-devuelto.ts';

const DISPUTA = {
  id: 'dp_prueba', status: 'lost', charge: 'ch_prueba', payment_intent: 'pi_prueba', amount: 2900, currency: 'eur',
} as unknown as Stripe.Dispute;

// Solo lecturas de Stripe: cualquier escritura reventaría la prueba.
const stripeFalso = (metodo = 'sepa_debit', factura: string | null = 'in_prueba') => ({
  charges: { retrieve: async () => ({ customer: 'cus_prueba', payment_method_details: { type: metodo } }) },
  invoicePayments: { list: async () => ({ data: factura ? [{ invoice: factura }] : [] }) },
}) as unknown as Stripe;

/** La reclamación de `webhook_events`, en memoria; `from` solo sabe leer. */
function baseFalsa() {
  const estado = new Map<string, string>();
  const rpc = async (f: string, a: { p_event_id: string }) => {
    if (f === 'reclamar_webhook_event') {
      const libre = !estado.has(a.p_event_id) || estado.get(a.p_event_id) === 'fallido';
      if (libre) estado.set(a.p_event_id, 'procesando');
      return { data: libre, error: null };
    }
    estado.set(a.p_event_id, f === 'completar_webhook_event' ? 'completado' : 'fallido');
    return { data: null, error: null };
  };
  const from = () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'studio-x', nombre: 'Estudio X' }], error: null }) }) }) });
  return { rpc, from } as unknown as SupabaseClient;
}

function buzon(respuestas: boolean[] = []) {
  const enviados: AvisoSepa[] = [];
  return { enviados, enviar: async (a: AvisoSepa) => { enviados.push(a); return { ok: respuestas.shift() ?? true }; } };
}

test('avisa una sola vez aunque lleguen «created», «closed» y un reenvío', async () => {
  const admin = baseFalsa(); const b = buzon();
  for (const status of ['needs_response', 'lost', 'lost']) {
    await avisarSepaDevuelto(admin, stripeFalso(), { ...DISPUTA, status } as Stripe.Dispute, b.enviar);
  }
  assert.equal(b.enviados.length, 1);
  assert.equal(b.enviados[0].clave, 'sepa-devuelto/dp_prueba');
  assert.match(b.enviados[0].lineas.join(' '), /29,00 EUR de Estudio X \(estudio studio-x\).*in_prueba.*sigue activo/);
});

test('si el correo no sale, lanza (Stripe reintenta) y el siguiente intento sí avisa', async () => {
  const admin = baseFalsa(); const b = buzon([false]);
  await assert.rejects(avisarSepaDevuelto(admin, stripeFalso(), DISPUTA, b.enviar), /sin enviar/);
  await avisarSepaDevuelto(admin, stripeFalso(), DISPUTA, b.enviar);
  await avisarSepaDevuelto(admin, stripeFalso(), DISPUTA, b.enviar);
  assert.equal(b.enviados.length, 2);
});

test('no avisa de una disputa de tarjeta, de un pago sin factura de suscripción ni de una ganada', async () => {
  const b = buzon();
  await avisarSepaDevuelto(baseFalsa(), stripeFalso('card'), DISPUTA, b.enviar);
  await avisarSepaDevuelto(baseFalsa(), stripeFalso('sepa_debit', null), DISPUTA, b.enviar);
  await avisarSepaDevuelto(baseFalsa(), stripeFalso(), { ...DISPUTA, status: 'won' } as Stripe.Dispute, b.enviar);
  assert.deepEqual(b.enviados, []);
});
