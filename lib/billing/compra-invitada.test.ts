import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { crearConRegistro } from './compra-invitada.ts';

// Base de mentira: filas en memoria con la unicidad (studio_id, referencia).
function base(falla: 'insert' | 'update' | null = null) {
  const filas: Record<string, unknown>[] = [];
  const donde = (hacer: (i: number) => { error: unknown }) => ({
    eq: (_s: string, studio: string) => ({ eq: async (_i: string, id: string) =>
      hacer(filas.findIndex((f) => f.studio_id === studio && f.id === id)) }),
  });
  const admin = { from: () => ({
    insert: async (f: Record<string, unknown>) => {
      if (falla === 'insert') return { error: { message: 'caída' } };
      filas.push({ referencia: null, recibo_id: null, ...f });
      return { error: null };
    },
    update: (c: Record<string, unknown>) => donde((i) => {
      if (falla === 'update') return { error: { message: 'caída' } };
      if (filas.some((f) => f.studio_id === filas[i].studio_id && f.referencia === c.referencia)) return { error: { code: '23505' } };
      Object.assign(filas[i], c);
      return { error: null };
    }),
    delete: () => donde((i) => { filas.splice(i, 1); return { error: null }; }),
  }) } as unknown as SupabaseClient;
  return { admin, filas, refs: () => filas.map((f) => f.referencia) };
}

const invitada = { studioId: 'e1', email: ' Ana@Example.test ' };
const sesion = (id: string) => async () => ({ id });

test('cada sesión distinta de la misma compra queda en el historial, no solo la última', async () => {
  const b = base();
  await crearConRegistro(b.admin, invitada, sesion('cs_test_uno'));
  await crearConRegistro(b.admin, invitada, sesion('cs_test_dos'));
  assert.deepEqual(b.refs(), ['cs_test_uno', 'cs_test_dos']);
  assert.deepEqual(b.filas.map((f) => f.recibo_id), ['rec-web-uno', 'rec-web-dos']);
  assert.ok(!JSON.stringify(b.filas).toLowerCase().includes('example'));
});

test('reintento que devuelve el mismo cobro: una sola fila', async () => {
  const b = base();
  await crearConRegistro(b.admin, invitada, sesion('pi_uno'));
  await crearConRegistro(b.admin, invitada, sesion('pi_uno'));
  assert.deepEqual(b.refs(), ['pi_uno']);
});

test('sin poder registrar no se llama a Stripe', async () => {
  let llamadas = 0;
  await assert.rejects(crearConRegistro(base('insert').admin, invitada, async () => ({ id: `pi_${++llamadas}` })));
  assert.equal(llamadas, 0);
});

test('si la creación o la anotación fallan, queda el intento sin referencia (no comprobable)', async () => {
  const a = base('update');
  assert.equal((await crearConRegistro(a.admin, invitada, sesion('pi_x'))).id, 'pi_x');
  assert.deepEqual(a.refs(), [null]);
  const b = base();
  await assert.rejects(crearConRegistro(b.admin, invitada, async () => { throw new Error('timeout'); }));
  assert.deepEqual(b.refs(), [null]);
});

test('petición rechazada por Stripe: no queda intento; una clave repetida con otros datos tampoco borra el de antes', async () => {
  const b = base();
  await crearConRegistro(b.admin, invitada, sesion('pi_previo'));
  for (const type of ['StripeInvalidRequestError', 'StripeConnectionError']) {
    await assert.rejects(crearConRegistro(b.admin, invitada, async () => { throw Object.assign(new Error('x'), { type }); }));
  }
  assert.deepEqual(b.refs(), ['pi_previo', null]);
});

test('compra con ficha: no se anota nada', async () => {
  const b = base();
  await crearConRegistro(b.admin, null, sesion('pi_ficha'));
  assert.equal(b.filas.length, 0);
});

// Las dos rutas solo crean pagos de plan a través del registro, y después de las puertas de edad y política.
for (const [ruta, crear] of [
  ['app/api/public/checkout-embebido/route.ts', /stripe\.paymentIntents\.create\(/g],
  ['app/api/stripe/checkout/route.ts', /stripe\.checkout\.sessions\.create\(/g],
] as const) {
  test(`${ruta}: ninguna creación fuera del registro`, () => {
    const codigo = readFileSync(ruta, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const creaciones = [...codigo.matchAll(crear)];
    assert.ok(creaciones.length > 0);
    for (const c of creaciones) assert.match(codigo.slice(c.index - 90, c.index), /crearConRegistro\(admin, invitada, \(\) =>\s*$/);
    assert.ok(codigo.indexOf('MENSAJE_POLITICA_NO_DISPONIBLE }') < creaciones[0].index);
  });
}
