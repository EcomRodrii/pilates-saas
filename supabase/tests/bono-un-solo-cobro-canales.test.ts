// Un bono comprado desde la app, desde la web («Contratar») o desde /reservar se cobra una vez: rutas y webhook
// reales (evento firmado con un secreto de prueba) contra el Supabase local del job `calidad-rls`, y Stripe SIMULADO
// con estado dentro de este mismo proceso (idempotencia, cancelar, caducar y listar). Ninguna llamada sale de la
// máquina. Cada caso termina conciliando cargos = recibos = bonos entregados, con el mismo importe. Datos ficticios.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as moduloNode from 'node:module';
import { pathToFileURL } from 'node:url';
import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { clienteStripeComoNode } from '../../lib/billing/stripe-cliente-como-node.ts';

const SECRETO_CONNECT = 'whsec_ensayo_connect_no_es_real';
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.SUPABASE_LOCAL_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.SUPABASE_LOCAL_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY,
  STRIPE_SECRET_KEY: 'sk_test_ensayo_no_es_real',
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_ensayo_no_es_real',
  STRIPE_WEBHOOK_SECRET: 'whsec_ensayo_plataforma_no_es_real',
  STRIPE_CONNECT_WEBHOOK_SECRET: SECRETO_CONNECT,
  STRIPE_PLATFORM_ACCOUNT_ID: 'acct_1EnsayoPlataforma',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3001',
});

// Fuera de Next no hay `after()`: se apunta la tarea y el test la espera.
const pendientes: Promise<unknown>[] = [];
(globalThis as unknown as { __despuesDeResponder: (t: unknown) => void }).__despuesDeResponder = (t) => {
  pendientes.push(typeof t === 'function' ? Promise.resolve().then(() => (t as () => unknown)()) : Promise.resolve(t));
};
const NEXT_SERVER = pathToFileURL(moduloNode.createRequire(import.meta.url).resolve('next/server.js')).href;
const VIRTUAL = 'next-server-ensayo:virtual';
type Gancho = {
  resolve(e: string, c: { parentURL?: string }, s: (e: string, c: object) => { url: string }): unknown;
  load(u: string, c: object, s: (u: string, c: object) => unknown): unknown;
};
(moduloNode as unknown as { registerHooks: (g: Gancho) => void }).registerHooks({
  resolve(especificador, contexto, siguiente) {
    const padre = contexto.parentURL ?? '';
    if (especificador === 'next/server' && padre.startsWith('file:') && !padre.includes('/node_modules/')) return { url: VIRTUAL, shortCircuit: true };
    return siguiente(especificador, contexto);
  },
  load(url, contexto, siguiente) {
    if (url !== VIRTUAL) return siguiente(url, contexto);
    const source = `import m from ${JSON.stringify(NEXT_SERVER)};
      export const NextRequest = m.NextRequest; export const NextResponse = m.NextResponse;
      export const userAgent = m.userAgent; export const connection = m.connection;
      export const after = (t) => globalThis.__despuesDeResponder(t);`;
    return { format: 'module', source, shortCircuit: true };
  },
});

// Nada de lo que corra aquí sale de la máquina.
const fetchDeVerdad = globalThis.fetch.bind(globalThis);
globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const u = new URL(typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) throw new Error(`petición cortada fuera de localhost (${u.origin})`);
  return fetchDeVerdad(entrada, init);
}) as typeof fetch;

// ── Stripe con estado ──
type Obj = Record<string, any>;
const cobros = new Map<string, Obj>();   // PaymentIntents
const sesiones = new Map<string, Obj>(); // sesiones de Checkout
const claves = new Map<string, { firma: string; estado: number; json: string }>();
let serie = 0;
const sinModelar: string[] = [];

const forma = (t: string) => {
  const o: Obj = {};
  for (const [k, v] of new URLSearchParams(t)) {
    const p = k.replace(/\]/g, '').split('[');
    let x = o;
    p.forEach((c, i) => { if (i === p.length - 1) x[c] = v; else x = x[c] ??= {}; });
  }
  return o;
};
const fallo = (estado: number, code: string, message = code) => ({ estado, json: { error: { type: 'invalid_request_error', code, message } } });
const ok = (json: Obj) => ({ estado: 200, json });

function atender(metodo: string, ruta: string, q: Obj, cuenta: string): { estado: number; json: Obj } {
  const creado = Math.floor(Date.now() / 1000);
  const suyos = (m: Map<string, Obj>) => [...m.values()].filter((o) => o.cuenta === cuenta);
  const mezcla = (o: Obj) => { for (const [k, v] of Object.entries(q.metadata ?? {})) { if (v === '') delete o.metadata[k]; else o.metadata[k] = v; } };
  let x: RegExpExecArray | null;
  if (metodo === 'POST' && ruta === '/v1/payment_intents') {
    const id = `pi_Ens${process.pid}x${++serie}`;
    const o = { id, object: 'payment_intent', status: 'requires_payment_method', amount: Number(q.amount), currency: 'eur', client_secret: `${id}_secret_ensayo`, metadata: q.metadata ?? {}, customer: q.customer ?? null, created: creado, latest_charge: null, cuenta };
    cobros.set(id, o);
    return ok(o);
  }
  if ((x = /^\/v1\/payment_intents\/([^/]+)(\/cancel)?$/.exec(ruta))) {
    const o = cobros.get(x[1]);
    if (!o || o.cuenta !== cuenta) return fallo(404, 'resource_missing');
    if (x[2]) {
      if (!['requires_payment_method', 'requires_action'].includes(o.status)) return fallo(400, 'payment_intent_unexpected_state');
      o.status = 'canceled';
    } else if (metodo === 'POST') mezcla(o);
    const cargo = o.status === 'succeeded' ? { id: `ch_${o.id}`, object: 'charge', refunded: false } : null;
    const expandido = Object.values(q.expand ?? {}).includes('latest_charge');
    return ok({ ...o, latest_charge: cargo && (expandido ? cargo : cargo.id) });
  }
  if (metodo === 'POST' && ruta === '/v1/checkout/sessions') {
    const id = `cs_test_Ens${process.pid}x${++serie}`;
    const total = Object.values(q.line_items ?? {}).reduce((s: number, l: any) => s + Number(l.price_data.unit_amount) * Number(l.quantity ?? 1), 0);
    const o = { id, object: 'checkout.session', mode: 'payment', status: 'open', payment_status: 'unpaid', url: `https://checkout.stripe.com/${id}`, client_secret: `${id}_secret_ensayo`, metadata: q.metadata ?? {}, customer: null, customer_email: q.customer_email ?? null, created: creado, amount_total: total, payment_intent: null, metadatosDelCobro: q.payment_intent_data?.metadata ?? {}, cuenta };
    sesiones.set(id, o);
    return ok(o);
  }
  if (metodo === 'GET' && ruta === '/v1/checkout/sessions') {
    return ok({ object: 'list', url: ruta, has_more: false, data: suyos(sesiones).reverse().filter((s) => !q.status || s.status === q.status) });
  }
  if ((x = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(ruta))) {
    const o = sesiones.get(x[1]);
    if (!o || o.cuenta !== cuenta) return fallo(404, 'resource_missing');
    if (x[2]) {
      if (o.status !== 'open') return fallo(400, 'checkout_session_not_open', `Only open sessions can be expired (${o.status})`);
      o.status = 'expired';
    } else if (metodo === 'POST') mezcla(o);
    return ok(o);
  }
  if ((x = /^\/v1\/accounts\/([^/]+)$/.exec(ruta))) return ok({ id: x[1], object: 'account', charges_enabled: true, capabilities: { card_payments: 'active', bizum_payments: 'active' } });
  if (ruta === '/v1/customer_sessions') return ok({ object: 'customer_session', client_secret: 'cuss_ensayo' });
  if (ruta.startsWith('/v1/customers')) return ok({ id: 'cus_Ensayo', object: 'customer', metadata: {} });
  if (metodo === 'GET' && ruta === '/v1/refunds') {
    const cargo = String(q.charge ?? '');
    const pi = cobros.get(cargo.replace(/^ch_/, ''));
    return ok({ object: 'list', url: ruta, has_more: false, data: pi ? [{ id: `re_${cargo}`, object: 'refund', status: 'succeeded', amount: pi.amount, charge: cargo }] : [] });
  }
  sinModelar.push(`${metodo} ${ruta}`);
  return ok({ id: 'x_ensayo', object: 'desconocido', data: [], has_more: false });
}

async function stripeSimulado(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = new URL(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);
  const metodo = (init?.method ?? 'GET').toUpperCase();
  const cabeceras = new Headers(init?.headers);
  const cuerpo = typeof init?.body === 'string' ? init.body : '';
  const cuenta = cabeceras.get('stripe-account') ?? '';
  const clave = metodo === 'POST' ? cabeceras.get('idempotency-key') : null;
  const q = forma(metodo === 'GET' ? u.search : cuerpo);
  await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 8)));
  const salida = (estado: number, json: string, repetida = false) => new Response(json, {
    status: estado, headers: { 'content-type': 'application/json', 'request-id': `req_${++serie}`, ...(repetida ? { 'idempotent-replayed': 'true' } : {}) },
  });
  const firma = `${u.pathname}|${cuerpo}`;
  const ya = clave ? claves.get(`${cuenta}|${clave}`) : undefined;
  if (ya) {
    return ya.firma === firma ? salida(ya.estado, ya.json, true)
      : salida(400, JSON.stringify({ error: { type: 'idempotency_error', message: 'misma clave, otros parámetros' } }));
  }
  const r = atender(metodo, u.pathname, q, cuenta);
  const json = JSON.stringify(r.json);
  if (clave) claves.set(`${cuenta}|${clave}`, { firma, estado: r.estado, json });
  return salida(r.estado, json);
}

{
  type Ctor = { prototype: { _getPropsFromConfig: (c: unknown) => Obj }; createFetchHttpClient: (f: typeof fetch) => unknown };
  const apuntar = (S: Ctor) => {
    const original = S.prototype._getPropsFromConfig;
    const cliente = clienteStripeComoNode(S.createFetchHttpClient(stripeSimulado as typeof fetch));
    S.prototype._getPropsFromConfig = function (config: unknown) {
      return { ...(original.call(this, config) ?? {}), maxNetworkRetries: 0, httpClient: cliente };
    };
  };
  apuntar(Stripe as unknown as Ctor);
}

// ── Lo que ve Stripe de un estudio ──
const pagables = (cuenta: string) => [
  ...[...cobros.values()].filter((p) => p.cuenta === cuenta && p.status === 'requires_payment_method'),
  ...[...sesiones.values()].filter((s) => s.cuenta === cuenta && s.status === 'open'),
];
const cargos = (cuenta: string): number[] => [
  ...[...cobros.values()].filter((p) => p.cuenta === cuenta && p.status === 'succeeded' && !p.deSesion).map((p) => p.amount as number),
  ...[...sesiones.values()].filter((s) => s.cuenta === cuenta && s.payment_status === 'paid').map((s) => s.amount_total as number),
];
/** La persona paga lo que tiene en pantalla. */
function pagar(o: Obj) {
  if (o.object === 'payment_intent') {
    Object.assign(o, { status: 'succeeded', amount_received: o.amount });
    return;
  }
  const pi = `pi_de_${o.id}`;
  cobros.set(pi, { id: pi, object: 'payment_intent', status: 'succeeded', amount: o.amount_total, amount_received: o.amount_total, metadata: { ...o.metadatosDelCobro }, customer: 'cus_Ensayo', created: o.created, cuenta: o.cuenta, deSesion: true });
  Object.assign(o, { status: 'complete', payment_status: 'paid', payment_intent: pi, customer: 'cus_Ensayo', customer_details: { email: o.customer_email, name: 'Persona Ensayo' } });
}

// ── El estudio y la persona ──
const admin = clienteAdminLocal();
const fixtures: StudioFixture[] = [];
type Ruta = { POST: (r: NextRequest) => Promise<Response> };
let embebido: Ruta, hospedado: Ruta, webhook: Ruta;
const persona = { userId: '', email: '', token: '' };
let n = 0;
const idUnico = (p: string) => `${p}-3353-${process.pid}-${Date.now()}-${++n}`;

async function insertar(tabla: string, fila: Obj) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

before(async () => {
  embebido = await import('../../app/api/public/checkout-embebido/route.ts');
  hospedado = await import('../../app/api/stripe/checkout/route.ts');
  webhook = await import('../../app/api/stripe/webhook/route.ts');
  persona.email = `${idUnico('persona')}@rls-test.invalid`;
  const password = 'rls-test-password-1234';
  const alta = await admin.auth.admin.createUser({ email: persona.email, password, email_confirm: true });
  assert.ok(alta.data.user, alta.error?.message);
  persona.userId = alta.data.user.id;
  const sesion = await clienteAnonLocal().auth.signInWithPassword({ email: persona.email, password });
  assert.ok(sesion.data.session, sesion.error?.message);
  persona.token = sesion.data.session.access_token;
});

after(async () => {
  console.log(`Stripe simulado · llamadas sin modelar: ${sinModelar.join(' | ') || 'ninguna'}`);
  for (const s of fixtures) {
    for (const tabla of ['reservas', 'pagos_clase', 'compras_plan_abiertas', 'facturas', 'recibos', 'suscripciones', 'planes_tarifa', 'sesiones', 'salas', 'tipos_clase', 'socios']) {
      await admin.from(tabla).delete().eq('studio_id', s.studioId);
    }
  }
  await limpiarFixtures(admin, fixtures);
  await admin.auth.admin.deleteUser(persona.userId).catch(() => {});
});

interface Estudio { id: string; cuenta: string }
async function estudio(): Promise<Estudio> {
  const s = await crearStudioConPropietaria(admin);
  fixtures.push(s);
  const cuenta = `acct_1Ens${process.pid}x${Date.now()}x${++n}`;
  const { error } = await admin.from('studios').update({ stripe_account_id: cuenta, compra_publica_modo: 'CREAR_FICHA' }).eq('id', s.studioId);
  assert.ok(!error, error?.message);
  return { id: s.studioId, cuenta };
}
async function bono(e: Estudio): Promise<string> {
  const id = idUnico('plan');
  await insertar('planes_tarifa', { id, studio_id: e.id, nombre: 'Bono 4', precio: 70, tipo: 'BONO', sesiones: 4, validez_dias: 90, activo: true, matricula: 0 });
  return id;
}
async function clase(e: Estudio): Promise<string> {
  const tipo = idUnico('tipo'), sala = idUnico('sala'), id = idUnico('ses');
  await insertar('tipos_clase', { id: tipo, studio_id: e.id, nombre: 'Pilates' });
  await insertar('salas', { id: sala, studio_id: e.id, nombre: sala, capacidad: 20 });
  const inicio = Date.now() + 3 * 86_400_000;
  await insertar('sesiones', { id, studio_id: e.id, tipo_clase_id: tipo, sala_id: sala, inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 50 * 60_000).toISOString(), aforo_maximo: 10 });
  return id;
}
async function nacerFicha(e: Estudio): Promise<string> {
  const id = idUnico('socio');
  await insertar('socios', { id, studio_id: e.id, auth_user_id: persona.userId, nombre: 'Persona', apellidos: 'Ensayo', email: persona.email });
  return id;
}

// ── Las tres puertas ──
interface Respuesta { status: number; id: string | null; codigo?: string; error?: string }
let ip = 0;
async function pedir(ruta: Ruta, url: string, cuerpo: Obj): Promise<Respuesta> {
  ip++;
  const res = await ruta.POST(new NextRequest(`http://localhost:3001${url}`, {
    method: 'POST', body: JSON.stringify(cuerpo),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${persona.token}`, 'x-forwarded-for': `10.33.${Math.floor(ip / 250)}.${ip % 250}` },
  }));
  const j = await res.json().catch(() => ({})) as Obj;
  const id = typeof j.clientSecret === 'string' ? j.clientSecret.split('_secret_')[0] : typeof j.url === 'string' ? j.url.split('/').pop() as string : null;
  return { status: res.status, id, codigo: j.codigo, error: j.error };
}
const app = (e: Estudio, planId: string, socioId: string | null) =>
  pedir(embebido, '/api/public/checkout-embebido', { studioId: e.id, planId, socioId, mayorDeEdad: true });
const web = (e: Estudio, planId: string, socioId: string | null) =>
  pedir(hospedado, '/api/stripe/checkout', { studioId: e.id, planId, socioId, socioEmail: persona.email, socioNombre: 'Persona', mayorDeEdad: true });
const datosDeReserva = (e: Estudio, planId: string, sesionId: string) =>
  ({ studioId: e.id, planId, sesionId, socioEmail: persona.email, socioNombre: 'Persona', socioTelefono: '+34600000000', aceptaCondiciones: true, mayorDeEdad: true });
const reservar = (e: Estudio, planId: string, sesionId: string) =>
  pedir(embebido, '/api/public/checkout-embebido', datosDeReserva(e, planId, sesionId));
const reservarBizum = (e: Estudio, planId: string, sesionId: string) =>
  pedir(hospedado, '/api/stripe/checkout', { ...datosDeReserva(e, planId, sesionId), bizum: true, totalMostradoCentimos: 7000 });

/** El webhook de Stripe: firmado, por la ruta real, esperando a lo que procesa tras responder. */
async function llegaWebhook(o: Obj, eventoId?: string, tipo?: string) {
  const esCobro = o.object === 'payment_intent';
  const { cuenta, deSesion: _d, metadatosDelCobro: _m, ...objeto } = o;
  const payload = JSON.stringify({
    id: eventoId ?? `evt_Ens${process.pid}x${Date.now()}x${++serie}`, object: 'event', account: cuenta, created: Math.floor(Date.now() / 1000),
    type: tipo ?? (esCobro ? 'payment_intent.succeeded' : 'checkout.session.completed'), data: { object: objeto },
  });
  const firma = new Stripe('sk_test_ensayo_no_es_real').webhooks.generateTestHeaderString({ payload, secret: SECRETO_CONNECT });
  const res = await webhook.POST(new NextRequest('http://localhost:3001/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': firma }, body: payload }));
  assert.equal(res.status, 200, 'el webhook acepta el evento firmado');
  while (pendientes.length) await Promise.allSettled(pendientes.splice(0));
}

/** Tras contestar las dos puertas: como mucho un cobro pagable. Si se cerraron los dos, se vuelve a pulsar. Se paga y se entrega. */
async function pagarYEntregar(e: Estudio, respuestas: Respuesta[], otraVez: () => Promise<Respuesta>) {
  const contexto = () => `${JSON.stringify(respuestas)} · sin modelar: ${sinModelar.join(' | ')}`;
  assert.ok(pagables(e.cuenta).length <= 1, `dos cobros pagables a la vez: ${contexto()}`);
  if (!pagables(e.cuenta).length) respuestas.push(await otraVez());
  const vivos = pagables(e.cuenta);
  assert.equal(vivos.length, 1, `hay un cobro que pagar: ${contexto()}`);
  pagar(vivos[0]);
  await llegaWebhook(vivos[0]);
}

/** cargos = recibos = bonos entregados, y mismo importe. */
async function conciliar(e: Estudio, esperados: number) {
  const recibos = await admin.from('recibos').select('importe, estado, suscripcion_id').eq('studio_id', e.id);
  const bonos = await admin.from('suscripciones').select('id').eq('studio_id', e.id);
  assert.ok(!recibos.error && !bonos.error, recibos.error?.message ?? bonos.error?.message);
  const cobrado = cargos(e.cuenta).sort();
  assert.equal(cobrado.length, esperados, 'cargos en Stripe');
  assert.equal(recibos.data.length, esperados, 'recibos');
  assert.equal(bonos.data.length, esperados, 'bonos entregados');
  assert.ok(recibos.data.every((r) => r.estado === 'COBRADO'), `recibos cobrados: ${JSON.stringify(recibos.data)}`);
  assert.deepEqual(recibos.data.map((r) => Math.round(Number(r.importe) * 100)).sort(), cobrado, 'mismo importe');
  assert.deepEqual(recibos.data.map((r) => r.suscripcion_id).sort(), bonos.data.map((b) => b.id).sort(), 'un recibo por bono');
}

async function fichas(e: Estudio) {
  const { data, error } = await admin.from('socios').select('id').eq('studio_id', e.id).ilike('email', persona.email);
  assert.ok(!error, error?.message);
  return data.length;
}
async function reservas(e: Estudio, estados: string[]) {
  const { data, error } = await admin.from('reservas').select('estado').eq('studio_id', e.id);
  assert.ok(!error, error?.message);
  assert.deepEqual(data.map((r) => r.estado), estados, 'como mucho una reserva');
}
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('253 · con ficha, app y web a la vez: un solo cobro pagable, un recibo y un bono', async () => {
  const e = await estudio();
  const socio = await nacerFicha(e);
  for (let i = 0; i < 20; i++) {
    const planId = await bono(e);
    const desfase = (i * 37) % 91;
    const [primera, segunda] = i % 2 ? [web, app] : [app, web];
    const respuestas = await Promise.all([primera(e, planId, socio), espera(desfase).then(() => segunda(e, planId, socio))]);
    await pagarYEntregar(e, respuestas, () => app(e, planId, socio));
    await conciliar(e, i + 1);
  }
});

for (const aLaVez of [false, true]) {
  const modo = aLaVez ? 'a la vez' : 'en orden';
  test(`254 · sin ficha y con el correo confirmado, web y después app ${modo}: un cobro y una sola ficha`, async () => {
    const e = await estudio();
    const planId = await bono(e);
    const primera = web(e, planId, null);
    if (aLaVez) await espera(30); else await primera;
    const socio = await nacerFicha(e);
    const respuestas = await Promise.all([primera, app(e, planId, socio)]);
    await pagarYEntregar(e, respuestas, () => app(e, planId, socio));
    assert.equal(await fichas(e), 1);
    await conciliar(e, 1);
  });

  for (const [medio, puerta] of [['tarjeta', reservar], ['Bizum', reservarBizum]] as const) {
    test(`255 · sin ficha, /reservar con clase (${medio}) y la app ${modo}: un cobro y una sola reserva`, async () => {
      const e = await estudio();
      const planId = await bono(e);
      const sesionId = await clase(e);
      const primera = puerta(e, planId, sesionId);
      if (aLaVez) await espera(30); else await primera;
      const socio = await nacerFicha(e);
      const respuestas = await Promise.all([primera, app(e, planId, socio)]);
      await pagarYEntregar(e, respuestas, () => app(e, planId, socio));
      assert.equal(await fichas(e), 1);
      await conciliar(e, 1);
      // La reserva la trae la compra hecha con clase; si el cobro que quedó es el de la app, no hay clase que reservar.
      const conClase = [...sesiones.values(), ...cobros.values()]
        .some((o) => o.cuenta === e.cuenta && o.metadata.sesionId && (o.status === 'complete' || o.status === 'succeeded'));
      await reservas(e, conClase ? ['CONFIRMADA'] : []);
    });
  }
}

test('256 · con el primero entregado, comprar otro igual a propósito: dos cargos, dos recibos y dos bonos', async () => {
  const e = await estudio();
  const socio = await nacerFicha(e);
  const planId = await bono(e);
  const primero = [await app(e, planId, socio)];
  await pagarYEntregar(e, primero, () => app(e, planId, socio));
  await conciliar(e, 1);
  const segundo = [await web(e, planId, socio)];
  await pagarYEntregar(e, segundo, () => web(e, planId, socio));
  await conciliar(e, 2);
});

test('257 · pagado en /reservar y sin entregar todavía: app y web contestan 409 y la entrega llega una sola vez', async () => {
  const e = await estudio();
  const planId = await bono(e);
  const sesionId = await clase(e);
  const primera = await reservar(e, planId, sesionId);
  const vivos = pagables(e.cuenta);
  assert.equal(vivos.length, 1, JSON.stringify(primera));
  pagar(vivos[0]);
  const socio = await nacerFicha(e);
  for (const r of [await app(e, planId, socio), await web(e, planId, socio)]) {
    assert.equal(r.status, 409, JSON.stringify(r));
    assert.equal(r.codigo, 'ya-pagado', JSON.stringify(r));
  }
  assert.equal(pagables(e.cuenta).length, 0, 'sin cobro nuevo');
  await llegaWebhook(vivos[0]);
  await llegaWebhook(vivos[0]);
  await conciliar(e, 1);
  await reservas(e, ['CONFIRMADA']);
});

test('F · app con sesión, sin ficha y sin clase: 403 sin cobro; la web vende una sola vez', async () => {
  const e = await estudio();
  const planId = await bono(e);
  const rechazada = await app(e, planId, null);
  assert.equal(rechazada.status, 403, JSON.stringify(rechazada));
  assert.equal(pagables(e.cuenta).length, 0, 'sin cobro');
  assert.equal(cargos(e.cuenta).length, 0);
  const respuestas = [await web(e, planId, null)];
  await nacerFicha(e);
  await pagarYEntregar(e, respuestas, () => web(e, planId, null));
  await conciliar(e, 1);
});

// Stripe entrega el mismo aviso más de una vez: la compra desde la app tiene que quedarse en una de cada cosa.
for (const caso of [
  { nombre: 'clase suelta', plan: { nombre: 'Clase suelta', precio: 15, tipo: 'PUNTUAL', sesiones: 1, validez_dias: 90 }, saldo: 0 },
  { nombre: 'cuota', plan: { nombre: 'Mensual ilimitada', precio: 89, tipo: 'MENSUAL', sesiones: null }, saldo: null },
]) {
  test(`webhook repetido · ${caso.nombre} desde la app: una reserva, un recibo, una factura y el saldo exacto`, async () => {
    const e = await estudio();
    // Sin NIF válido no se emite factura; «facturas» sin cadena Veri*Factu.
    const { error } = await admin.from('studios').update({ nif: 'B12345674', modo_facturacion: 'facturas' }).eq('id', e.id);
    assert.ok(!error, error?.message);
    const socio = await nacerFicha(e);
    const planId = idUnico('plan');
    await insertar('planes_tarifa', { id: planId, studio_id: e.id, activo: true, matricula: 0, ...caso.plan });
    const sesionId = await clase(e);

    const r = await pedir(embebido, '/api/public/checkout-embebido', { ...datosDeReserva(e, planId, sesionId), socioId: socio });
    assert.equal(r.status, 200, JSON.stringify(r));
    const [cobro, ...otros] = pagables(e.cuenta);
    assert.ok(cobro && !otros.length, 'un solo cobro pagable');
    pagar(cobro);
    const evento = `evt_Ens${process.pid}xrepetido${Date.now()}x${++serie}`;
    await llegaWebhook(cobro, evento);
    await llegaWebhook(cobro, evento);
    // Y el mismo pago anunciado con otro identificador de evento.
    await llegaWebhook(cobro);

    const filas = async (tabla: string, columnas: string) => {
      const q = await admin.from(tabla).select(columnas).eq('studio_id', e.id);
      assert.ok(!q.error, `${tabla}: ${q.error?.message}`);
      return q.data as unknown as Obj[];
    };
    const recibos = await filas('recibos', 'id, estado, importe');
    assert.deepEqual(recibos.map((x) => [x.estado, Number(x.importe)]), [['COBRADO', caso.plan.precio]]);
    const facturas = await filas('facturas', 'recibo_id, total');
    assert.deepEqual(facturas.map((x) => [x.recibo_id, Number(x.total)]), [[recibos[0].id, caso.plan.precio]]);
    const suscripciones = await filas('suscripciones', 'sesiones_restantes');
    assert.deepEqual(suscripciones.map((x) => x.sesiones_restantes), [caso.saldo]);
    await reservas(e, ['CONFIRMADA']);
    assert.deepEqual((await filas('pagos_clase', 'estado')).map((x) => x.estado), ['RESERVADA']);
    assert.equal(cargos(e.cuenta).length, 1, 'un solo cargo');
  });
}

// ── Bonos combinados: el circuito de dinero por las rutas reales, en los dos canales ──
const COMBINADOS = {
  'Mix 4': { precio: 69, bolsas: [['reformer'], ['yoga', 'fuerza']] },
  'Fusión 4': { precio: 55, bolsas: [['yoga'], ['fuerza']] },
} as const;
const ABIERTA = { bonos_combinados_venta_abierta: true, bonos_combinados_tarifa_cerrada: 'VISIBLES', bonos_combinados_cobro_abierto: 'RESPETAR' };

async function filasDe(e: Estudio, tabla: string, columnas: string): Promise<Obj[]> {
  const q = await admin.from(tabla).select(columnas).eq('studio_id', e.id);
  assert.ok(!q.error, `${tabla}: ${q.error?.message}`);
  return q.data as unknown as Obj[];
}
const saldoDe = (s: Obj) => (s.bolsas as { restantes: number }[]).map((b) => b.restantes);
const nadaEntregado = async (e: Estudio, cuando: string) => {
  assert.deepEqual(await filasDe(e, 'suscripciones', 'id'), [], `${cuando}: sin bono`);
  assert.deepEqual((await filasDe(e, 'recibos', 'estado')).filter((r) => r.estado === 'COBRADO'), [], `${cuando}: sin recibo cobrado`);
  assert.deepEqual(await filasDe(e, 'facturas', 'id'), [], `${cuando}: sin factura`);
  assert.equal(cargos(e.cuenta).length, 0, `${cuando}: sin cargo`);
};

/** Estudio sintético con su tarifa combinada publicada y una clase de cada actividad. */
async function combinado(nombre: keyof typeof COMBINADOS) {
  const { precio, bolsas } = COMBINADOS[nombre];
  const e = await estudio();
  const propietaria = fixtures[fixtures.length - 1].comoPropietaria;
  // Sin NIF válido no se emite factura; «facturas» sin cadena Veri*Factu.
  const act = await admin.from('studios').update({ nif: 'B12345674', modo_facturacion: 'facturas', bonos_combinados_activo: true, bonos_combinados_venta_abierta: false, cancelacion_ventana_horas: 1 }).eq('id', e.id);
  assert.ok(!act.error, act.error?.message);
  const tipos: Record<string, string> = {};
  const salas: Record<string, string> = {};
  for (const t of ['reformer', 'yoga', 'fuerza', 'otra']) {
    tipos[t] = idUnico('tipo'); salas[t] = idUnico('sala');
    await insertar('tipos_clase', { id: tipos[t], studio_id: e.id, nombre: t });
    await insertar('salas', { id: salas[t], studio_id: e.id, nombre: salas[t], capacidad: 10 });
  }
  const planId = idUnico('plan');
  await insertar('planes_tarifa', {
    id: planId, studio_id: e.id, nombre, precio, tipo: 'BONO', sesiones: 4, validez_dias: 30, activo: true, matricula: 0,
    reparto_sesiones: bolsas.map((b, i) => ({ id: `g${i + 1}`, sesiones: 2, tipos: b.map((t) => tipos[t]) })),
  });
  for (const t of bolsas.flat()) await insertar('plan_tipos_clase', { studio_id: e.id, plan_id: planId, tipo_clase_id: tipos[t] });
  let hora = 0;
  const clase = async (t: string) => {
    const id = idUnico('ses');
    const inicio = Date.now() + 3 * 86_400_000 + ++hora * 3_600_000;
    await insertar('sesiones', { id, studio_id: e.id, tipo_clase_id: tipos[t], sala_id: salas[t], inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 50 * 60_000).toISOString(), aforo_maximo: 10 });
    return id;
  };
  const reservarConBono = async (socio: string, sesion: string) => {
    const r = await admin.rpc('reservar_plaza', { p_studio_id: e.id, p_sesion_id: sesion, p_socio_id: socio, p_reserva_id: idUnico('res'), p_suscripcion_id: 'elige-la-base' });
    return r.error?.message ?? null;
  };
  const venta = async (valores: Obj) => {
    const r = await admin.from('studios').update(valores).eq('id', e.id);
    assert.ok(!r.error, r.error?.message);
  };
  return { e, propietaria, planId, precio, bolsas, clase, reservarConBono, venta };
}

for (const nombre of ['Mix 4', 'Fusión 4'] as const) {
  for (const canal of ['app', 'web'] as const) {
    test(`combinado · ${nombre} por la ${canal}: cerrado no cobra; ${canal === 'web' ? 'reintento' : `tarjeta rechazada, 3DS ${nombre === 'Mix 4' ? 'abandonado' : 'superado'}`} y aviso repetido dejan un cobro, un recibo, una factura y dos saldos`, async () => {
      const c = await combinado(nombre);
      const socio = await nacerFicha(c.e);
      const sinModelarAntes = sinModelar.length;
      const pulsar = () => (canal === 'app' ? app : web)(c.e, c.planId, socio);

      // Venta cerrada y tarifa escondida: no se crea nada que cobrar.
      const cerrada = await pulsar();
      assert.deepEqual([cerrada.status, cerrada.codigo, pagables(c.e.cuenta).length], [409, 'plan-no-disponible', 0], `venta cerrada: ${JSON.stringify(cerrada)}`);
      await c.venta(ABIERTA);
      await admin.from('planes_tarifa').update({ activo: false }).eq('id', c.planId);
      const escondida = await pulsar();
      assert.deepEqual([escondida.status, pagables(c.e.cuenta).length], [409, 0], `tarifa sin publicar: ${JSON.stringify(escondida)}`);
      await admin.from('planes_tarifa').update({ activo: true }).eq('id', c.planId);

      const primera = await pulsar();
      assert.equal(primera.status, 200, JSON.stringify(primera));
      const [intento] = pagables(c.e.cuenta);
      // Tarjeta rechazada: el cobro sigue abierto y no se entrega nada.
      if (canal === 'app') await llegaWebhook(intento, undefined, 'payment_intent.payment_failed');
      await nadaEntregado(c.e, 'tarjeta rechazada');
      const reintento = await pulsar();
      assert.equal(reintento.status, 200, JSON.stringify(reintento));
      assert.deepEqual(pagables(c.e.cuenta).map((p) => p.id), [reintento.id], 'al reintentar sigue habiendo un solo cobro que pagar, y es el que se enseña');

      // 3DS a medias: nada entregado y no se abre un segundo cobro.
      if (canal === 'app') {
        const [conDesafio] = pagables(c.e.cuenta);
        conDesafio.status = 'requires_action';
        await llegaWebhook(conDesafio, undefined, 'payment_intent.requires_action');
        await nadaEntregado(c.e, '3DS a medias');
        const vivos = () => [...cobros.values()].filter((p) => p.cuenta === c.e.cuenta && ['requires_payment_method', 'requires_action'].includes(p.status)).map((p) => p.id);
        const enCurso = await pulsar();
        assert.deepEqual([enCurso.status, enCurso.codigo, vivos()], [409, 'pago-a-medias', [conDesafio.id]], JSON.stringify(enCurso));
        if (nombre === 'Mix 4') {
          // Abandonado (pasados los 10 minutos): se cancela y se abre uno solo.
          // La app cuenta desde el apunte de la compra; envejecen él y el cobro.
          const { data: apuntes, error: sinEnvejecer } = await admin.from('compras_plan_abiertas')
            .update({ actualizado_en: new Date(Date.now() - 11 * 60_000).toISOString() })
            .eq('studio_id', c.e.id).eq('estado', 'ABIERTA').select('id');
          assert.deepEqual([sinEnvejecer, apuntes?.length], [null, 1], 'un solo apunte de compra abierto');
          conDesafio.created -= 11 * 60;
          const tras = await pulsar();
          assert.equal(tras.status, 200, JSON.stringify(tras));
          assert.equal(conDesafio.status, 'canceled', 'el abandonado se cancela');
          assert.deepEqual(vivos(), [tras.id], 'un solo cobro vivo, y es el que se enseña');
        } else {
          // Supera el desafío del banco: es ese mismo cobro el que termina pagado.
          conDesafio.status = 'requires_payment_method';
        }
      }

      const [cobro, ...otros] = pagables(c.e.cuenta);
      assert.ok(cobro && !otros.length, 'un solo cobro pagable');
      pagar(cobro);
      const evento = `evt_Ens${process.pid}xcombinado${Date.now()}x${++serie}`;
      await llegaWebhook(cobro, evento);
      assert.equal(await c.reservarConBono(socio, await c.clase(c.bolsas[0][0])), null);
      await llegaWebhook(cobro, evento);
      await llegaWebhook(cobro);

      const recibos = await filasDe(c.e, 'recibos', 'id, estado, importe');
      assert.deepEqual(recibos.map((r) => [r.estado, Number(r.importe)]), [['COBRADO', c.precio]]);
      assert.deepEqual((await filasDe(c.e, 'facturas', 'recibo_id, total')).map((f) => [f.recibo_id, Number(f.total)]), [[recibos[0].id, c.precio]]);
      const bonos = await filasDe(c.e, 'suscripciones', 'estado, sesiones_restantes, bolsas, fecha_inicio, fecha_fin');
      assert.deepEqual(bonos.map((b) => [b.estado, b.sesiones_restantes, saldoDe(b)]), [['ACTIVA', 3, [1, 2]]], 'dos saldos de 2, uno ya gastado: la reentrega no lo rellena');
      assert.equal((Date.parse(bonos[0].fecha_fin) - Date.parse(bonos[0].fecha_inicio)) / 86_400_000, 30, 'caduca a los 30 días');
      assert.equal(pagables(c.e.cuenta).length, 0, 'no queda nada por cobrar');
      assert.deepEqual(sinModelar.slice(sinModelarAntes).filter((x) => x.startsWith('POST ')), [], 'ninguna escritura en Stripe sin simular');
    });
  }

  test(`combinado · ${nombre} comprado al reservar en la web: otra actividad no cobra; la suya queda reservada, y cerrar la venta a medias no pierde el pago`, async () => {
    const c = await combinado(nombre);
    await c.venta(ABIERTA);
    const ajena = await reservar(c.e, c.planId, await c.clase('otra'));
    assert.deepEqual([ajena.status, pagables(c.e.cuenta).length], [400, 0], JSON.stringify(ajena));
    const pedida = await reservar(c.e, c.planId, await c.clase(c.bolsas[1][0]));
    assert.equal(pedida.status, 200, JSON.stringify(pedida));
    // Se para la venta con el pago en pantalla: ese se entrega igual, y no se abre ninguno nuevo.
    await c.venta({ bonos_combinados_venta_abierta: false });
    const [cobro, ...otros] = pagables(c.e.cuenta);
    assert.ok(cobro && !otros.length, 'un solo cobro pagable');
    pagar(cobro);
    await llegaWebhook(cobro);
    assert.deepEqual((await filasDe(c.e, 'suscripciones', 'bolsas')).map(saldoDe), [[2, 1]]);
    await reservas(c.e, ['CONFIRMADA']);
    assert.equal((await filasDe(c.e, 'recibos', 'id')).length, 1);
    assert.equal((await filasDe(c.e, 'facturas', 'id')).length, 1);
    const tarde = await reservar(c.e, c.planId, await c.clase(c.bolsas[0][0]));
    assert.deepEqual([tarde.status, tarde.codigo], [409, 'plan-no-disponible'], JSON.stringify(tarde));
    assert.equal(pagables(c.e.cuenta).length, 0, 'con la venta parada no hay cobro nuevo');
    assert.equal(cargos(c.e.cuenta).length, 1, 'un solo cargo');
  });

  test(`combinado · ${nombre} devuelto: avisa sin tocar nada y, al revertirlo el estudio, no queda saldo en ninguna actividad`, async () => {
    const c = await combinado(nombre);
    await c.venta(ABIERTA);
    const socio = await nacerFicha(c.e);
    const compra = await (nombre === 'Mix 4' ? app : web)(c.e, c.planId, socio);
    assert.equal(compra.status, 200, JSON.stringify(compra));
    const [cobro] = pagables(c.e.cuenta);
    pagar(cobro);
    await llegaWebhook(cobro);
    const primeraActividad = c.bolsas[0][0];
    assert.equal(await c.reservarConBono(socio, await c.clase(primeraActividad)), null);
    const [previa] = await filasDe(c.e, 'reservas', 'id');

    const pi = cobro.object === 'payment_intent' ? cobro : cobros.get(cobro.payment_intent)!;
    const cargo = { id: `ch_${pi.id}`, object: 'charge', payment_intent: pi.id, refunded: true, amount: pi.amount, amount_refunded: pi.amount, cuenta: c.e.cuenta };
    await llegaWebhook(cargo, undefined, 'charge.refunded');
    await llegaWebhook(cargo, undefined, 'charge.refunded');
    const [dev, ...mas] = await filasDe(c.e, 'devoluciones', 'id, estado');
    assert.ok(dev && !mas.length, `una sola devolución anotada · sin modelar: ${sinModelar.join(' | ')}`);
    assert.equal(dev.estado, 'PENDIENTE_REVISION');
    assert.deepEqual((await filasDe(c.e, 'suscripciones', 'bolsas')).map(saldoDe), [[1, 2]], 'la devolución sola no quita nada');

    const { data: sesion } = await c.propietaria.auth.getSession();
    const revertir = await import('../../app/api/devoluciones/revertir/route.ts');
    const res = await revertir.POST(new NextRequest('http://localhost:3001/api/devoluciones/revertir', {
      method: 'POST', body: JSON.stringify({ devolucionId: dev.id, accion: 'REVERTIR' }),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${sesion.session!.access_token}` },
    }));
    assert.equal(res.status, 200, await res.clone().text());
    const [bono] = await filasDe(c.e, 'suscripciones', 'estado, sesiones_restantes, bolsas');
    assert.deepEqual([bono.estado, bono.sesiones_restantes, saldoDe(bono)], ['CANCELADA', 0, [0, 0]]);
    assert.notEqual(await c.reservarConBono(socio, await c.clase(primeraActividad)), null, 'con el bono devuelto no se reserva');
    assert.notEqual(await c.reservarConBono(socio, await c.clase(c.bolsas[1][0])), null, 'tampoco la otra actividad');
    const anulada = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: c.e.id, p_reserva_id: previa.id, p_socio_id: null, p_omitir_penalizacion: false });
    assert.ok(!anulada.error, anulada.error?.message);
    assert.deepEqual((await filasDe(c.e, 'suscripciones', 'estado')).map((x) => x.estado), ['CANCELADA']);
    assert.notEqual(await c.reservarConBono(socio, await c.clase(primeraActividad)), null, 'cancelar después no revive el bono');
  });
}
