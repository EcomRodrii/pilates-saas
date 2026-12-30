// I-079: bajar de Estudio a Founding lo hace soporte cambiando el precio EN STRIPE (el panel solo sube). Aquí se
// fija lo que la app escribe en la base cuando llega ese cambio: el webhook REAL, con firma real, contra Postgres de
// verdad (job `calidad-rls`). Stripe es falso y no hay red: esto NO prueba facturas, prorrateo ni cuándo se cobra.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import Stripe from 'stripe';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { entitlementsDe } from '../../lib/billing/entitlements.ts';

const SECRETO = 'whsec_prueba_local';
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.SUPABASE_LOCAL_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.SUPABASE_LOCAL_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY,
  STRIPE_SECRET_KEY: 'sk_test_sin_red',
  STRIPE_BILLING_WEBHOOK_SECRET: SECRETO,
  STRIPE_PRICE_BASE: 'price_prueba_founding',
  STRIPE_PRICE_ESTUDIO: 'price_prueba_estudio',
  STRIPE_PRICE_ADDON_IA: 'price_prueba_ia',
  STRIPE_PRICE_ADDON_DECISIONES: 'price_prueba_decisiones',
  STRIPE_PRICE_ADDON_SUSTITUCIONES: 'price_prueba_sustituciones',
});

// ── Stripe falso ────────────────────────────────────────────────────────────
// Se cambian los métodos del prototipo de cada recurso: la ruta crea su propio `new Stripe()`.
const suscripciones = new Map<string, Stripe.Subscription>();
let escriturasEnStripe = 0;
const molde = new Stripe('sk_test_sin_red');
const parchear = (recurso: object, metodos: Record<string, unknown>) => Object.assign(Object.getPrototypeOf(recurso), metodos);
const vacio = async () => ({ data: [] });
parchear(molde.subscriptions, {
  retrieve: async (id: string) => suscripciones.get(id) ?? Promise.reject(Object.assign(new Error('no existe'), { code: 'resource_missing' })),
  list: vacio,
  search: vacio,
  update: async () => { escriturasEnStripe++; },
});
const lineasCreadas: string[] = [];
parchear(molde.subscriptionItems, {
  del: async () => { escriturasEnStripe++; },
  create: async (p: { price: string }) => { escriturasEnStripe++; lineasCreadas.push(p.price); return {}; },
});
parchear(molde.customers, { search: vacio });
// Cualquier otra llamada a Stripe que no esté arriba no sale a la red: falla.
const peticionReal = https.request;
https.request = ((...args: Parameters<typeof https.request>) => {
  if (JSON.stringify(args[0]).includes('api.stripe.com')) throw new Error('llamada a Stripe sin falsear');
  return peticionReal(...args);
}) as typeof https.request;

const admin = clienteAdminLocal();
const fixtures: StudioFixture[] = [];
let POST: (req: NextRequest) => Promise<Response>;
let n = 0;
const sufijo = `${process.pid}-${Date.now()}`;
const AHORA = Math.floor(Date.now() / 1000);
const FIN = AHORA + 30 * 86_400;

before(async () => { ({ POST } = await import('../../app/api/billing/webhook/route.ts')); });
after(async () => { https.request = peticionReal; await limpiarFixtures(admin, fixtures); });

async function estudioEnEstudio(regimenAddons: boolean) {
  const f = await crearStudioConPropietaria(admin); fixtures.push(f);
  const sub = `sub_i079_${sufijo}_${n++}`;
  const { error } = await admin.from('studios').update({
    plan: 'ESTUDIO', subscription_status: 'active', subscription_id: sub, stripe_customer_id: `cus_${sub}`,
    regimen_addons: regimenAddons, addons: [],
  }).eq('id', f.studioId);
  assert.ok(!error, error?.message);
  return { id: f.studioId, sub, f };
}

/** Deja la suscripción en Stripe como la dejaría soporte y entrega el aviso, firmado. */
async function avisar(
  e: { id: string; sub: string },
  s: { precios: string[]; estado?: Stripe.Subscription.Status; metadata?: Record<string, string> },
  { eventoId = `evt_i079_${sufijo}_${n++}`, creado = AHORA, tipo = 'customer.subscription.updated' } = {},
) {
  const sub = {
    id: e.sub, object: 'subscription', status: s.estado ?? 'active', customer: `cus_${e.sub}`, latest_invoice: null,
    cancel_at_period_end: false, metadata: { studioId: e.id, plan: 'BASE', ...s.metadata },
    items: { data: s.precios.map((price, i) => ({ id: `si_${e.sub}_${i}`, price: { id: price }, current_period_end: FIN })) },
  } as unknown as Stripe.Subscription;
  suscripciones.set(e.sub, sub);
  const cuerpo = JSON.stringify({ id: eventoId, object: 'event', type: tipo, created: creado, data: { object: sub, previous_attributes: { items: {} } } });
  const res = await POST(new NextRequest('http://localhost/api/billing/webhook', {
    method: 'POST', body: cuerpo,
    headers: { 'stripe-signature': molde.webhooks.generateTestHeaderString({ payload: cuerpo, secret: SECRETO }) },
  }));
  assert.equal(res.status, 200);
  return await res.json() as { duplicate?: boolean };
}

async function leer(id: string) {
  const { data, error } = await admin.from('studios')
    .select('plan, subscription_status, subscription_id, current_period_end, regimen_addons, addons').eq('id', id).single();
  assert.ok(!error, error?.message);
  const d = data as { plan: string; subscription_status: string; subscription_id: string; current_period_end: string; regimen_addons: boolean; addons: string[] };
  const permisos = entitlementsDe({ plan: d.plan as 'BASE', subscriptionStatus: d.subscription_status, regimenAddons: d.regimen_addons, addons: d.addons });
  return { ...d, addons: [...d.addons].sort(), permisos: (['ia', 'decisiones', 'sustitucionesAutonomas'] as const).filter((f) => permisos.features[f]) };
}

const TODO = ['ia', 'decisiones', 'sustitucionesAutonomas'];

test('I-079: cambiar el precio a Founding deja la misma suscripción en BASE; reentregado o atrasado no cambia nada', async () => {
  const e = await estudioEnEstudio(false);
  const eventoId = `evt_i079_${sufijo}_bajada`;
  await avisar(e, { precios: ['price_prueba_founding'] }, { eventoId });
  const bajada = await leer(e.id);
  assert.deepEqual(
    { plan: bajada.plan, estado: bajada.subscription_status, sub: bajada.subscription_id, addons: bajada.addons, regimen: bajada.regimen_addons, permisos: bajada.permisos },
    { plan: 'BASE', estado: 'active', sub: e.sub, addons: [], regimen: false, permisos: TODO },
  );
  assert.equal(new Date(bajada.current_period_end).getTime(), FIN * 1000);

  assert.equal((await avisar(e, { precios: ['price_prueba_founding'] }, { eventoId })).duplicate, true);
  // Un aviso anterior que llega tarde: se lee la suscripción de AHORA y no resucita Estudio.
  await avisar(e, { precios: ['price_prueba_founding'] }, { creado: AHORA - 3600 });
  assert.deepEqual(await leer(e.id), bajada);
  assert.equal(escriturasEnStripe, 0);
});

test('I-079: con régimen de complementos, tras la bajada solo quedan las funciones contratadas', async () => {
  const con = await estudioEnEstudio(true);
  await avisar(con, { precios: ['price_prueba_ia', 'price_prueba_founding', 'price_prueba_decisiones'], metadata: { regimen: 'addons' } });
  const a = await leer(con.id);
  assert.deepEqual([a.plan, a.addons, a.permisos], ['BASE', ['decisiones', 'ia'], ['ia', 'decisiones']]);

  const sin = await estudioEnEstudio(true);
  await avisar(sin, { precios: ['price_prueba_founding'] });
  const b = await leer(sin.id);
  assert.deepEqual([b.plan, b.addons, b.permisos], ['BASE', [], []]);
});

test('I-079: errores de soporte que la base refleja tal cual (el procedimiento los prohíbe)', async () => {
  // Poner `regimen=addons` a quien no tenía ese régimen le quita las tres funciones.
  const marca = await estudioEnEstudio(false);
  await avisar(marca, { precios: ['price_prueba_founding'], metadata: { regimen: 'addons' } });
  assert.deepEqual([(await leer(marca.id)).regimen_addons, (await leer(marca.id)).permisos], [true, []]);

  // Un precio que la app no conoce con la metadata sin corregir: la app sigue en Estudio.
  const ajeno = await estudioEnEstudio(false);
  await avisar(ajeno, { precios: ['price_prueba_desconocido'], metadata: { plan: 'ESTUDIO' } });
  assert.equal((await leer(ajeno.id)).plan, 'ESTUDIO');
  assert.equal(escriturasEnStripe, 0);
});

test('I-079: tras la bajada, una renovación impagada conserva plan y funciones; la cancelación queda escrita', async () => {
  const e = await estudioEnEstudio(false);
  await avisar(e, { precios: ['price_prueba_founding'] }, { creado: AHORA - 20 });
  await avisar(e, { precios: ['price_prueba_founding'], estado: 'past_due' }, { creado: AHORA - 10 });
  const impago = await leer(e.id);
  assert.deepEqual([impago.plan, impago.subscription_status, impago.permisos], ['BASE', 'past_due', TODO]);

  await avisar(e, { precios: ['price_prueba_founding'], estado: 'canceled' }, { tipo: 'customer.subscription.deleted' });
  const baja = await leer(e.id);
  assert.deepEqual([baja.plan, baja.subscription_status], ['BASE', 'canceled']);
});

test('I-079: solo la propietaria toca la suscripción; el complemento se rechaza en Estudio y se puede pedir tras la bajada', async () => {
  const addons = await import('../../app/api/billing/addons/route.ts');
  const cambiarPlan = await import('../../app/api/billing/cambiar-plan/route.ts');
  const miSuscripcion = await import('../../app/api/billing/mi-suscripcion/route.ts');
  const e = await estudioEnEstudio(true);
  const token = async (c: StudioFixture['comoPropietaria']) => (await c.auth.getSession()).data.session!.access_token;
  const peticion = (tk: string | null, cuerpo?: unknown) => new NextRequest('http://localhost/api/billing', {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { ...(tk ? { Authorization: `Bearer ${tk}` } : {}), 'Content-Type': 'application/json' },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  });
  const activarIa = (tk: string | null) => addons.POST(peticion(tk, { addon: 'ia', activar: true }));
  const bajarPorElPanel = (tk: string | null) => cambiarPlan.POST(peticion(tk, { plan: 'BASE' }));

  for (const rol of ['INSTRUCTOR', 'RECEPCION', 'MANAGER'] as const) {
    const tk = await token((await crearInstructora(admin, e.id, rol)).comoInstructora);
    assert.deepEqual(
      [(await activarIa(tk)).status, (await bajarPorElPanel(tk)).status, (await miSuscripcion.GET(peticion(tk))).status],
      [403, 403, 403], rol,
    );
  }
  assert.deepEqual([(await activarIa(null)).status, (await bajarPorElPanel(null)).status], [401, 401]);

  const duena = await token(e.f.comoPropietaria);
  // La app no baja de plan: ni a la propietaria.
  assert.equal((await bajarPorElPanel(duena)).status, 409);
  // Antes de la bajada (Estudio lo incluye todo) no hay complemento que comprar.
  const antes = await activarIa(duena);
  assert.deepEqual([antes.status, (await antes.json() as { codigo: string }).codigo], [409, 'no-hace-falta']);
  assert.deepEqual(lineasCreadas, []);

  // Después de la bajada, el complemento se pide con normalidad: llega a crearse su línea en Stripe.
  await avisar(e, { precios: ['price_prueba_founding'], metadata: { regimen: 'addons' } });
  await activarIa(duena);
  assert.deepEqual(lineasCreadas, ['price_prueba_ia']);
});
