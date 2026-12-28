import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { atenderFalloDePago, avisarSiToca, type IncidenteFila } from './servidor.ts';
import { POLITICA_POR_DEFECTO, avisosEnviados, diasOmitidosPorBaja } from './reglas.ts';

// Sin clave de correo nada sale: un intento de envío se ve como 'no_se_pudo_enviar'.
delete process.env.RESEND_API_KEY;

const incidente: IncidenteFila = {
  stripe_invoice_id: 'in_1', studio_id: 's1', cadena_id: null, estado: 'ABIERTO', importe_cents: 2900,
  motivo_codigo: null, motivo_texto: null, siguiente_intento: null, abierto_en: '2026-01-01T10:00:00Z', avisos: [{ dia: 0, tipo: 'primero' }],
};

function falsos(estadoSub: string, fila: IncidenteFila | null = incidente) {
  const registrados: string[] = [];
  const admin = {
    rpc: async (_n: string, a: { p_dia: number; p_tipo: string }) => { registrados.push(`${a.p_dia}:${a.p_tipo}`); return { data: true, error: null }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fila && { ...fila, nombre: 'E', plan: 'BASE', owner_auth_user_id: 'u' }, error: null }) }) }) }),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'p@fixture.test' } } }) } },
  } as unknown as SupabaseClient;
  const stripe = {
    invoices: { retrieve: async () => ({ parent: { subscription_details: { subscription: 'sub_1' } } }) },
    subscriptions: { retrieve: async () => ({ status: estadoSub }) },
  } as unknown as Stripe;
  return { admin, stripe, registrados };
}

const dia8 = new Date('2026-01-09T11:00:00Z');

test('suscripción de baja: ni recordatorio ni restricción; quedan como omitidos', async () => {
  const { admin, stripe, registrados } = falsos('canceled');
  assert.equal(await avisarSiToca(admin, incidente, dia8, POLITICA_POR_DEFECTO, stripe), 'nada_que_avisar');
  assert.deepEqual(registrados, ['2:baja', '5:baja', '7:baja']);
});

test('suscripción viva con deuda: el aviso se sigue intentando', async () => {
  const { admin, stripe, registrados } = falsos('past_due');
  assert.equal(await avisarSiToca(admin, incidente, dia8, POLITICA_POR_DEFECTO, stripe), 'no_se_pudo_enviar');
  assert.equal(registrados[0], '7:restriccion');
});

test('un fallo que llega tarde a un incidente ya cerrado no avisa ni cae al respaldo', async () => {
  const { admin, stripe } = falsos('active', { ...incidente, estado: 'RECUPERADO' });
  assert.equal(await atenderFalloDePago(admin, stripe, 'in_1'), 'nada_que_avisar');
});

test('los omitidos por la baja no cuentan como enviados y se pueden decir aparte', () => {
  const avisos = [{ dia: 0, tipo: 'primero' }, { dia: 2, tipo: 'saltado' }, { dia: 5, tipo: 'baja' }, { dia: 7, tipo: 'baja' }];
  assert.deepEqual(avisosEnviados(avisos).map((a) => a.dia), [0]);
  assert.deepEqual(diasOmitidosPorBaja(avisos), [5, 7]);
});
