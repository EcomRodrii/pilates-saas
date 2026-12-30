// I-079: recibo SEPA devuelto después de cobrado. Un aviso, una vez, y nada más.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarSepaDevuelto, type AvisoSepa } from './sepa-devuelto.ts';

const AHORA = Date.parse('2027-03-01T12:00:00Z');
const HORA = 3600_000;
const DISPUTA = {
  id: 'dp_prueba', status: 'lost', charge: 'ch_prueba', payment_intent: 'pi_prueba', amount: 2900, currency: 'eur',
  created: AHORA / 1000,
} as unknown as Stripe.Dispute;
const CLAVE = 'billing:sepa-devuelto:dp_prueba';

// Solo lecturas de Stripe: cualquier escritura reventaría la prueba.
const stripeFalso = (metodo = 'sepa_debit', factura: string | null = 'in_prueba') => ({
  charges: { retrieve: async () => ({ customer: 'cus_prueba', payment_method_details: { type: metodo } }) },
  invoicePayments: { list: async () => ({ data: factura ? [{ invoice: factura }] : [] }) },
}) as unknown as Stripe;

interface Fila { estado: string; tipo: string; recibido_en: string }

/** `webhook_events` en memoria, con la semántica de reclamación del SQL; `studios` solo se lee. */
function baseFalsa() {
  const filas = new Map<string, Fila>();
  const rota = { reclamar: false, completar: false, soltar: false };
  const rpc = async (_f: string, a: { p_event_id: string; p_tipo: string }) => {
    if (rota.reclamar) return { data: null, error: { message: 'caída' } };
    const fila = filas.get(a.p_event_id);
    if (!fila) filas.set(a.p_event_id, { estado: 'procesando', tipo: a.p_tipo, recibido_en: new Date(AHORA).toISOString() });
    else if (fila.estado === 'fallido') Object.assign(fila, { estado: 'procesando', tipo: a.p_tipo });
    else return { data: false, error: null };
    return { data: true, error: null };
  };
  const from = (tabla: string) => {
    if (tabla !== 'webhook_events') {
      return { select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'studio-x', nombre: 'Estudio X' }], error: null }) }) }) };
    }
    return {
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: filas.get(id) ?? null, error: null }) }) }),
      update: (cambios: Partial<Fila>) => {
        const filtro: Record<string, string> = {};
        const q = {
          eq: (c: string, v: string) => { filtro[c] = v; return q; },
          select: async () => {
            if (cambios.estado === 'completado' ? rota.completar : rota.soltar) return { data: null, error: { message: 'caída' } };
            const fila = filas.get(filtro.id);
            if (!fila || (filtro.estado && fila.estado !== filtro.estado)) return { data: [], error: null };
            Object.assign(fila, cambios);
            return { data: [{ id: filtro.id }], error: null };
          },
        };
        return q;
      },
    };
  };
  return { admin: { rpc, from } as unknown as SupabaseClient, filas, rota };
}

function buzon(respuestas: boolean[] = []) {
  const enviados: AvisoSepa[] = [];
  return { enviados, enviar: async (a: AvisoSepa) => { enviados.push(a); return { ok: respuestas.shift() ?? true }; } };
}

const avisar = (base: ReturnType<typeof baseFalsa>, enviar: (a: AvisoSepa) => Promise<{ ok: boolean }>, ahora = AHORA, disputa = DISPUTA) =>
  avisarSepaDevuelto(base.admin, stripeFalso(), disputa, enviar, ahora);

test('avisa una sola vez aunque lleguen «created», «closed» y un reenvío', async () => {
  const base = baseFalsa(); const b = buzon();
  for (const status of ['needs_response', 'lost', 'lost']) {
    await avisar(base, b.enviar, AHORA, { ...DISPUTA, status } as Stripe.Dispute);
  }
  assert.equal(b.enviados.length, 1);
  assert.equal(b.enviados[0].clave, 'sepa-devuelto/dp_prueba');
  assert.match(b.enviados[0].lineas.join(' '), /29,00 EUR de Estudio X \(estudio studio-x\).*in_prueba.*sigue activo/);
  assert.equal(base.filas.get(CLAVE)?.estado, 'completado');
});

test('dos entregas a la vez: una envía y la otra NO puede contestar OK hasta que esté enviado', async () => {
  const base = baseFalsa(); const b = buzon();
  let soltar!: () => void;
  const envioLento = async (a: AvisoSepa) => { await new Promise<void>((r) => { soltar = r; }); return b.enviar(a); };
  const primera = avisar(base, envioLento);
  await new Promise((r) => setImmediate(r));
  await assert.rejects(avisar(base, b.enviar), /sin terminar en otra entrega/);
  soltar();
  await primera;
  await avisar(base, b.enviar);
  assert.equal(b.enviados.length, 1);
});

test('si el correo no sale, lanza y el reintento sí avisa', async () => {
  const base = baseFalsa(); const b = buzon([false]);
  await assert.rejects(avisar(base, b.enviar), /sin enviar/);
  assert.equal(base.filas.get(CLAVE)?.estado, 'fallido');
  await avisar(base, b.enviar);
  await avisar(base, b.enviar);
  assert.equal(b.enviados.length, 2);
});

test('si no se puede completar o liberar el marcador, nunca termina bien', async () => {
  for (const roto of ['completar', 'soltar', 'reclamar'] as const) {
    const base = baseFalsa(); const b = buzon(roto === 'soltar' ? [false] : []);
    base.rota[roto] = true;
    await assert.rejects(avisar(base, b.enviar), roto);
    base.rota[roto] = false;
    // El marcador que quedó «procesando» sigue ocupado: tampoco se contesta OK.
    if (roto !== 'reclamar') await assert.rejects(avisar(base, b.enviar), /sin terminar/, roto);
  }
});

test('reintento tras caducar la reclamación: dentro de la ventana reenvía con la MISMA clave', async () => {
  const base = baseFalsa(); const b = buzon();
  base.rota.completar = true;
  await assert.rejects(avisar(base, b.enviar));
  base.rota.completar = false;
  base.filas.get(CLAVE)!.estado = 'fallido'; // lo que hace el SQL al caducar: deja reclamarlo
  await avisar(base, b.enviar, AHORA + 22 * HORA);
  assert.deepEqual(b.enviados.map((a) => a.clave), ['sepa-devuelto/dp_prueba', 'sepa-devuelto/dp_prueba']);
});

test('fuera de la ventana de Resend no reenvía: queda registrado para conciliar', async () => {
  const base = baseFalsa(); const b = buzon([false]);
  await assert.rejects(avisar(base, b.enviar));
  await avisar(base, b.enviar, AHORA + 24 * HORA);
  await avisar(base, b.enviar, AHORA + 48 * HORA);
  assert.equal(b.enviados.length, 1);
  const fila = base.filas.get(CLAVE)!;
  assert.deepEqual([fila.estado, fila.tipo], ['fallido', 'sepa-devuelto-conciliar']);
});

test('disputa más vieja que la purga y sin marcador: no se sabe si se avisó, no se envía', async () => {
  const base = baseFalsa(); const b = buzon();
  await avisar(base, b.enviar, AHORA, { ...DISPUTA, created: AHORA / 1000 - 31 * 86_400 } as Stripe.Dispute);
  assert.equal(b.enviados.length, 0);
  assert.equal(base.filas.get(CLAVE)?.tipo, 'sepa-devuelto-conciliar');
});

test('no avisa de una disputa de tarjeta, de un pago sin factura de suscripción ni de una ganada', async () => {
  const b = buzon();
  await avisarSepaDevuelto(baseFalsa().admin, stripeFalso('card'), DISPUTA, b.enviar, AHORA);
  await avisarSepaDevuelto(baseFalsa().admin, stripeFalso('sepa_debit', null), DISPUTA, b.enviar, AHORA);
  await avisar(baseFalsa(), b.enviar, AHORA, { ...DISPUTA, status: 'won' } as Stripe.Dispute);
  assert.deepEqual(b.enviados, []);
});
