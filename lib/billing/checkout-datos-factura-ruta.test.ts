import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';

// Antes de abrir un pago NUEVO en real hacen falta nombre fiscal y NIF. POST real de /api/billing/checkout con la base
// inventada y Stripe sustituido en memoria: ningún cargo ni llamada a Stripe es posible. Identificadores ficticios.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_PRICE_BASE = 'price_base';
delete process.env.STRIPE_CUPON_FIN_DE_ANO;

type Fila = Record<string, unknown>;
let estudio: Fila;
let recompensa: Fila | null;
let escrituras: { tabla: string; cuerpo: Fila }[];
let stripeHecho: { que: string; con: unknown }[];
let abiertas: Fila[];
let suscripciones: Fila[];
let falla: 'nombre' | 'nif' | null;

// El cliente de Stripe en Node sale por `https`, no por `fetch`: se corta también, por si la ruta usara un método sin sustituir.
https.request = (() => { throw new Error('Stripe cortado en la prueba'); }) as typeof https.request;

const responder = (c: unknown) => new Response(JSON.stringify(c), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname.endsWith('stripe.com')) throw new Error('Stripe cortado en la prueba');
  if (url.pathname.endsWith('/auth/v1/user')) return responder({ id: 'u1', email: 'duena@example.test', aud: 'authenticated' });
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  const metodo = init.method ?? 'GET';
  if (tabla === 'rpc/reclamar_checkout_lock') return responder(true);
  if (tabla.startsWith('rpc/')) return responder(null);
  if (metodo !== 'GET') {
    escrituras.push({ tabla, cuerpo: init.body ? JSON.parse(String(init.body)) : {} });
    if (tabla === 'studios') Object.assign(estudio, JSON.parse(String(init.body)));
    return responder(uno ? { id: 'ok' } : []);
  }
  const filas: Record<string, unknown[]> = {
    studios: url.searchParams.has('exigir_doble_factor') || url.searchParams.has('subscription_id') ? [] : [estudio],
    review_boost_recompensas: recompensa ? [recompensa] : [],
  };
  const f = filas[tabla] ?? [];
  return responder(uno ? f[0] ?? null : f);
}) as typeof fetch;

async function preparar() {
  const { default: Stripe } = await import('stripe');
  const s = new Stripe('sk_test_falso');
  const poner = (recurso: object, nombre: string, hacer: (...a: unknown[]) => unknown) => {
    (Object.getPrototypeOf(recurso) as Record<string, unknown>)[nombre] = async (...a: unknown[]) => hacer(...a);
  };
  const apuntar = (que: string, con: unknown) => { stripeHecho.push({ que, con }); };
  poner(s.customers, 'create', (p) => { apuntar('cliente', p); return { id: 'cus_prueba' }; });
  poner(s.customers, 'update', (_id, p) => { if (falla === 'nombre' && (p as Fila).name) throw new Error('boom'); apuntar('actualizar', p); return {}; });
  poner(s.customers, 'retrieve', () => ({ invoice_settings: { custom_fields: null } }));
  poner(s.customers, 'listTaxIds', () => ({ data: [] }));
  poner(s.customers, 'createTaxId', (_id, p) => { if (falla === 'nif') throw new Error('tax_id_invalid'); apuntar('nif', p); return {}; });
  poner(s.subscriptions, 'list', () => ({ data: suscripciones }));
  poner(s.checkout.sessions, 'list', () => ({ data: abiertas }));
  poner(s.checkout.sessions, 'expire', (id) => { apuntar('caducar', id); return {}; });
  poner(s.checkout.sessions, 'create', (p) => { apuntar('sesion', p); return { id: 'cs_nueva', url: 'https://checkout.stripe.com/c/pay/cs_test_x' }; });
}

async function pagar(datosFiscales?: Fila, opciones: { clave?: string } = {}) {
  await preparar();
  process.env.STRIPE_SECRET_KEY = opciones.clave ?? 'sk_live_inventada';
  process.env.VERCEL_ENV = (opciones.clave ?? '').startsWith('sk_test') ? 'preview' : 'production';
  const { POST } = await import('@/app/api/billing/checkout/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/billing/checkout', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
    body: JSON.stringify({ plan: 'BASE', ...(datosFiscales ? { datosFiscales } : {}) }),
  }));
  return { status: res.status, cuerpo: (await res.json()) as Fila };
}

function empezar(cambios: Fila = {}) {
  estudio = {
    id: 'e1', nombre: 'Estudio Prueba', razon_social: null, nif: null, email: 'duena@example.test', cadena_id: null,
    stripe_customer_id: 'cus_prueba', subscription_id: null, subscription_status: 'trial_expirado',
    owner_auth_user_id: 'u1', creado_en: '2026-01-01T00:00:00Z', ...cambios,
  };
  recompensa = null; escrituras = []; stripeHecho = []; abiertas = []; suscripciones = []; falla = null;
}
const hecho = (que: string) => stripeHecho.filter(h => h.que === que).map(h => h.con);
const sesionVieja = (id: string, extra: Fila = {}) => ({ id, mode: 'subscription', url: 'u', metadata: { plan: 'BASE' }, tax_id_collection: { enabled: true }, discounts: [], ...extra });
const DATOS = { razonSocial: 'Ana Ejemplo', nif: '12345678Z' };

test('datos incompletos: 409, sin sesión, sin escribir y sin gastar el descuento', async () => {
  empezar(); recompensa = { id: 'r1', stripe_coupon_id: 'cupon_20' };
  const r = await pagar();
  assert.deepEqual([r.status, r.cuerpo.codigo], [409, 'datos_fiscales'], String(r.cuerpo.error));
  assert.equal(hecho('sesion').length, 0);
  assert.deepEqual(escrituras, []);
});

test('pestaña antigua: se cierra la que no tiene descuento y se conserva la que sí', async () => {
  empezar(); abiertas = [sesionVieja('cs_sin'), sesionVieja('cs_con', { discounts: [{ coupon: 'cupon_20' }] })];
  await pagar();
  assert.deepEqual(hecho('caducar'), ['cs_sin']);
});

test('con los datos se guarda y el pago se abre sin volver a pedir el nombre', async () => {
  empezar();
  const r = await pagar(DATOS);
  assert.equal(r.status, 200, String(r.cuerpo.error));
  assert.deepEqual(escrituras.find(e => e.tabla === 'studios')?.cuerpo, { razon_social: 'Ana Ejemplo', nif: '12345678Z' });
  const sesion = hecho('sesion')[0] as Fila;
  assert.equal('tax_id_collection' in sesion, false);
  assert.deepEqual(sesion.customer_update, { address: 'auto' });
});

test('NIE: pasa el control y llega a Stripe como es_cif', async () => {
  empezar();
  const r = await pagar({ razonSocial: 'Ana Ejemplo', nif: 'X1234567L' });
  assert.equal(r.status, 200, String(r.cuerpo.error));
  assert.deepEqual(hecho('nif'), [{ type: 'es_cif', value: 'X1234567L' }]);
});

test('fuera de España: paga, su identificación va en la factura y no se guarda como NIF', async () => {
  empezar();
  const r = await pagar({ razonSocial: 'Ana Ejemplo GmbH', nif: 'CHE-123.456.789', noResidente: true });
  assert.equal(r.status, 200, String(r.cuerpo.error));
  assert.deepEqual(escrituras.find(e => e.tabla === 'studios')?.cuerpo, { razon_social: 'Ana Ejemplo GmbH' });
  assert.equal(hecho('nif').length, 0);
  assert.ok(hecho('actualizar').some(p => JSON.stringify(p).includes('CHE-123.456.789')));
});

for (const que of ['nombre', 'nif'] as const) {
  test(`fallo al sincronizar (${que}): 503 y ningún pago abierto`, async () => {
    empezar(); falla = que; abiertas = [sesionVieja('cs_sin')]; recompensa = { id: 'r1', stripe_coupon_id: 'cupon_20' };
    const r = await pagar(DATOS);
    assert.equal(r.status, 503);
    assert.equal(hecho('sesion').length, 0);
    assert.deepEqual(hecho('caducar'), ['cs_sin']);
    assert.equal(escrituras.some(e => e.tabla === 'review_boost_recompensas'), false);
  });
}

test('el descuento ya canjeado en una pestaña antigua pasa a la sesión nueva', async () => {
  empezar(); abiertas = [sesionVieja('cs_con', { discounts: [{ coupon: 'cupon_20' }] })];
  const r = await pagar(DATOS);
  assert.equal(r.status, 200, String(r.cuerpo.error));
  assert.deepEqual((hecho('sesion')[0] as Fila).discounts, [{ coupon: 'cupon_20' }]);
});

test('quien tiene el plan gratis y decide pagar también completa los datos', async () => {
  empezar({ subscription_status: 'gratis' });
  assert.equal((await pagar()).cuerpo.codigo, 'datos_fiscales');
});

test('modo de pruebas: no se piden datos', async () => {
  empezar();
  const r = await pagar(undefined, { clave: 'sk_test_inventada' });
  assert.equal(r.status, 200, String(r.cuerpo.error));
});

test('quien ya paga (renovaciones) no ve el bloqueo de datos', async () => {
  empezar({ subscription_id: 'sub_1', subscription_status: 'active' });
  const r = await pagar();
  assert.equal(r.status, 409);
  assert.notEqual(r.cuerpo.codigo, 'datos_fiscales');
  assert.equal(stripeHecho.length, 0);
});
