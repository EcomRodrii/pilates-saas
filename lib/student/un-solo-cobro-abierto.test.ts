import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { comprarConBizum, iniciarCompra, sigueALaVenta } from './comprar.ts';
import { iniciarPagoDeClase } from './pagar-clase.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que la app le dice al servidor al abrir un cobro para que cierre ANTES el que dejó por otro canal. Sin ello, la
// tarjeta y el Bizum de la misma compra se podían completar los dos (lo que hace el servidor con esto:
// `lib/billing/pago-en-pantalla.integracion.test.ts` y `stripe-mock.integracion.test.ts`).
// ─────────────────────────────────────────────────────────────────────────────
const TARJETA = '/api/public/checkout-embebido';
const BIZUM = '/api/stripe/checkout';
const SECRETO = 'pi_1Tarjeta_secret_abc';

let guardado: Map<string, string>;
let respuestas: Record<string, { status: number; cuerpo: unknown }>;
let pedidos: { ruta: string; cuerpo: Record<string, unknown> }[];
let destino: string | null;
const original = globalThis.fetch;
const ponerGlobal = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });

beforeEach(() => {
  guardado = new Map(); pedidos = []; destino = null; respuestas = {};
  ponerGlobal('sessionStorage', {
    getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); },
  });
  const location = { origin: 'https://ejemplo.test', pathname: '/portal/a', set href(u: string) { destino = u; }, assign(u: string) { destino = u; } };
  ponerGlobal('window', { location, top: { location } });
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const ruta = String(url);
    const r = respuestas[ruta];
    if (!r) throw new TypeError(`sin red: ${ruta}`);
    pedidos.push({ ruta, cuerpo: JSON.parse(String(init?.body ?? '{}')) });
    return new Response(JSON.stringify(r.cuerpo), { status: r.status });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = original;
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'sessionStorage');
});
const bizum = (planId = 'bono', secreto: string | undefined = SECRETO) => comprarConBizum('st', planId, 'so', null, null, true, 7000, secreto);

test('⚠️ de la tarjeta al Bizum: manda el cobro de la hoja y dice que lo deja', async () => {
  respuestas[BIZUM] = { status: 200, cuerpo: { url: 'https://checkout.stripe.com/x', paginaDeStripe: 'cs_test_1' } };
  assert.deepEqual(await bizum(), { ok: true });
  assert.equal(destino, 'https://checkout.stripe.com/x');
  assert.deepEqual([pedidos[0].cuerpo.pagoAnterior, pedidos[0].cuerpo.abandonaPagoAnterior], [SECRETO, true]);
});

test('⚠️ de vuelta de Bizum: la página que abrió viaja en el cobro con tarjeta y en otro Bizum, solo para ESE plan', async () => {
  respuestas[BIZUM] = { status: 200, cuerpo: { url: 'https://checkout.stripe.com/x', paginaDeStripe: 'cs_test_1' } };
  respuestas[TARJETA] = { status: 200, cuerpo: { clientSecret: 'pi_2_secret_x', importe: 70, total: 70 } };
  await bizum();
  await iniciarCompra('st', 'bono', 'so', null);
  await iniciarCompra('st', 'otro', 'so', null);
  await bizum();
  assert.deepEqual(pedidos.map(p => p.cuerpo.paginaDeStripeAnterior ?? null), [null, 'cs_test_1', null, 'cs_test_1']);
});

test('⚠️ el de tarjeta ya estaba pagado: se dice que es SU pago; el de otro cobro, no', async () => {
  for (const [pi, yaPagado] of [['pi_1Tarjeta', true], ['pi_DeOtro', undefined], [undefined, undefined]] as const) {
    respuestas[BIZUM] = { status: 409, cuerpo: { codigo: 'pago-en-curso', error: 'Ya has pagado.', ...(pi ? { pi } : {}) } };
    const r = await bizum();
    assert.deepEqual([r.ok, !r.ok && r.error, !r.ok && r.yaPagado], [false, 'Ya has pagado.', yaPagado], String(pi));
    assert.equal(destino, null, 'y no sale a pagar otra vez');
  }
});

test('⚠️ el bono de la lista de espera dice para qué es; el pago de una clase, no', async () => {
  respuestas[TARJETA] = { status: 200, cuerpo: { clientSecret: 'pi_2_secret_x', importe: 70, total: 70 } };
  const comun = { studioId: 'st', planId: 'bono', socioId: 'so', spotId: null, codigoDescuento: null, aceptaCondiciones: true };
  await iniciarPagoDeClase({ ...comun, sesionId: null, esperaDe: 'ses-llena', abandona: true });
  await iniciarPagoDeClase({ ...comun, sesionId: 'ses', abandona: true });
  // Y si salió a pagar ese mismo plan con Bizum desde la tienda, también manda esa página.
  respuestas[BIZUM] = { status: 200, cuerpo: { url: 'https://checkout.stripe.com/x', paginaDeStripe: 'cs_test_1' } };
  await bizum();
  await iniciarPagoDeClase({ ...comun, sesionId: null, esperaDe: 'ses-llena' });
  assert.equal(pedidos.pop()?.cuerpo.paginaDeStripeAnterior, 'cs_test_1');
  pedidos.pop();
  assert.deepEqual(pedidos.map(p => [p.cuerpo.esperaDeSesionId ?? null, p.cuerpo.sesionId ?? null, p.cuerpo.abandonaPagoAnterior]), [['ses-llena', null, true], [null, 'ses', true]]);
});

const CERRADO = 'Ya no está disponible. En este intento no se te ha cobrado nada. Si ya lo habías pagado, míralo en Mis membresías.';
test('cerrado con la tienda abierta: la app lo sabe y no ofrece reintentar; si no se ha podido comprobar, sí', async () => {
  respuestas[TARJETA] = { status: 409, cuerpo: { error: 'Ese plan ya no está disponible', codigo: 'plan-no-disponible' } };
  assert.deepEqual(await iniciarCompra('st', 'bono', 'so', null), { ok: false, error: CERRADO, sinReintento: true, noDisponible: true });
  respuestas[BIZUM] = respuestas[TARJETA];
  assert.deepEqual(await bizum(), { ok: false, error: CERRADO, noDisponible: true });
  assert.equal(destino, null, 'no sale a pagar a ningún sitio');
  respuestas[TARJETA] = { status: 503, cuerpo: { error: 'No hemos podido comprobar ese plan.' } };
  assert.deepEqual(await iniciarCompra('st', 'bono', 'so', null), { ok: false, error: 'No hemos podido comprobar ese plan.' });
});

test('al elegirlo: solo un «no» del servidor lo quita; sin red o sin respuesta no se afirma nada', async () => {
  const VENTA = '/api/public/venta-plan?studioId=st&planId=bono';
  const casos: [unknown, number, boolean | null][] = [[{ aLaVenta: false }, 200, false], [{ aLaVenta: true }, 200, true], [{}, 200, null], [{ error: 'x' }, 503, null], [{ aLaVenta: false }, 429, null]];
  for (const [cuerpo, status, esperado] of casos) {
    respuestas[VENTA] = { status, cuerpo };
    assert.equal(await sigueALaVenta('st', 'bono'), esperado, JSON.stringify([cuerpo, status]));
  }
  respuestas = {};
  assert.equal(await sigueALaVenta('st', 'bono'), null);
});
