// Stripe SIMULADO y buzón de correo, en un proceso aparte y solo en esta máquina. No es Stripe ni Stripe TEST: lo que
// pase aquí dice cómo reacciona la app a cada respuesta, no lo que haría Stripe. Con estado (cobrar, cancelar, caducar,
// repetir por clave) solo para las llamadas que hacen las dos compras del recorrido; cualquier otra se apunta en
// `sinSimular` y la prueba falla al final. El buzón contesta como Resend y guarda el correo: no sale ninguno.
import http from 'node:http';

const PUERTO = Number(process.env.SIMULADOR_PUERTO ?? 4010);
const AQUI = `http://localhost:${PUERTO}`;
const cobros = new Map(), paginas = new Map(), clientes = new Map(), metodos = new Map(), cargos = new Map(), eventos = [], claves = new Map();
const correos = [], sinSimular = [];
let serie = 0;
const nuevo = (prefijo) => `${prefijo}_simulado${String(++serie).padStart(5, '0')}`;
const ahora = () => Math.floor(Date.now() / 1000);

/** `a[b][c]=1` → { a: { b: { c: '1' } } }, que es como manda Stripe los parámetros. */
function leer(texto) {
  const o = {};
  for (const [k, v] of new URLSearchParams(texto)) {
    const ruta = k.replaceAll(']', '').split('[');
    let x = o;
    for (const paso of ruta.slice(0, -1)) x = x[paso] ??= {};
    x[ruta.at(-1)] = v;
  }
  return o;
}
class Rechazo extends Error {
  constructor(estado, code, message = code) { super(message); this.estado = estado; this.code = code; }
}
const lista = (url, data) => ({ object: 'list', url, has_more: false, data });
const mezclar = (o, metadata = {}) => { for (const [k, v] of Object.entries(metadata)) { if (v === '') delete o.metadata[k]; else o.metadata[k] = v; } };
const avisar = (type, objeto) => eventos.push({
  id: nuevo('evt'), object: 'event', cuenta: objeto.cuenta, api_version: '2026-06-24.dahlia', created: ahora(), livemode: false,
  pending_webhooks: 1, request: { id: null, idempotency_key: null }, type, data: { object: structuredClone(objeto) },
});
const ver = (pi, expandir = []) => ({ ...pi, latest_charge: pi.latest_charge && expandir.includes('latest_charge') ? cargos.get(pi.latest_charge) : pi.latest_charge });

function crearCobro(datos, cuenta) {
  const id = nuevo('pi');
  const pi = {
    id, object: 'payment_intent', status: 'requires_payment_method', amount: Number(datos.amount), amount_received: 0, currency: 'eur',
    client_secret: `${id}_secret_simulado`, metadata: datos.metadata ?? {}, customer: datos.customer ?? null, description: datos.description ?? null,
    receipt_email: datos.receipt_email ?? null, setup_future_usage: datos.setup_future_usage ?? null, payment_method: null, latest_charge: null,
    payment_method_types: ['card'], next_action: null, last_payment_error: null, created: ahora(), livemode: false, cuenta,
  };
  cobros.set(id, pi);
  return pi;
}
function cobrar(pi, tipo) {
  if (pi.status !== 'requires_payment_method') throw new Rechazo(400, 'payment_intent_unexpected_state', pi.status);
  const cargo = {
    id: nuevo('ch'), object: 'charge', amount: pi.amount, amount_refunded: 0, refunded: false, captured: true, paid: true, status: 'succeeded',
    currency: 'eur', customer: pi.customer, payment_intent: pi.id, payment_method_details: { type: tipo }, metadata: { ...pi.metadata }, created: ahora(), livemode: false,
  };
  cargos.set(cargo.id, cargo);
  const metodo = nuevo('pm');
  metodos.set(metodo, tipo);
  Object.assign(pi, { status: 'succeeded', amount_received: pi.amount, payment_method: metodo, payment_method_types: [tipo], latest_charge: cargo.id });
  avisar('payment_intent.succeeded', pi);
  return pi;
}
function pagarPagina(id) {
  const s = paginas.get(id);
  if (s?.status !== 'open') throw new Rechazo(400, 'checkout_session_not_open');
  const cliente = { id: nuevo('cus'), object: 'customer', email: s.customer_email, metadata: {}, created: ahora(), livemode: false };
  clientes.set(cliente.id, cliente);
  const pi = crearCobro({ amount: s.amount_total, metadata: { ...s.pid.metadata }, customer: cliente.id }, s.cuenta);
  cobrar(pi, 'bizum');
  Object.assign(s, { status: 'complete', payment_status: 'paid', payment_intent: pi.id, customer: cliente.id, url: null, customer_details: { email: s.customer_email, name: 'Clienta Ficticia', phone: null } });
  avisar('checkout.session.completed', s);
  return s;
}

function atender(metodo, url, q, cuenta) {
  const [, , recurso, a, b, c] = url.pathname.split('/');
  const expandir = Object.values(q.expand ?? {});
  const suyo = (mapa, id) => {
    const o = mapa.get(id);
    if (!o || o.cuenta !== cuenta) throw new Rechazo(404, 'resource_missing');
    return o;
  };
  const deLaCuenta = (mapa) => [...mapa.values()].filter((o) => o.cuenta === cuenta).reverse();
  const pide = `${metodo} ${recurso}`;

  if (pide === 'GET accounts') return { id: a, object: 'account', charges_enabled: true, payouts_enabled: true, details_submitted: true, capabilities: { card_payments: 'active', bizum_payments: 'active' } };
  if (pide === 'GET balance') return { object: 'balance', livemode: false, available: [], pending: [] };
  if (pide === 'POST customer_sessions') return { object: 'customer_session', client_secret: 'cuss_secret_simulado', customer: q.customer, livemode: false, expires_at: ahora() + 1800 };
  if (recurso === 'customers') {
    const o = a ? clientes.get(a) : { id: nuevo('cus'), object: 'customer', metadata: {}, created: ahora(), livemode: false };
    if (!o) throw new Rechazo(404, 'resource_missing');
    if (metodo === 'POST') { for (const k of ['email', 'name', 'phone']) if (k in q) o[k] = q[k]; mezclar(o, q.metadata); clientes.set(o.id, o); }
    return o;
  }
  if (pide === 'GET payment_methods') {
    const type = metodos.get(a) ?? 'card';
    return { id: a, object: 'payment_method', type, ...(type === 'card' ? { card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2034 } } : {}), customer: null, livemode: false };
  }
  if (pide === 'GET charges' && a) return cargos.get(a) ?? (() => { throw new Rechazo(404, 'resource_missing'); })();
  if (pide === 'GET refunds') return lista(url.pathname, []);
  if (pide === 'GET disputes') return lista(url.pathname, []);
  if (pide === 'GET events') return a ? eventos.find((e) => e.id === a) : lista(url.pathname, eventos.filter((e) => e.cuenta === cuenta).toReversed());

  if (recurso === 'payment_intents') {
    if (!a) return metodo === 'POST' ? crearCobro(q, cuenta) : lista(url.pathname, deLaCuenta(cobros).map((o) => ver(o, expandir)));
    const pi = suyo(cobros, a);
    // Confirma la clienta, desde su navegador y con el secreto de su cobro.
    if (b === 'confirm') { if (q.client_secret !== pi.client_secret) throw new Rechazo(400, 'client_secret'); return cobrar(pi, 'card'); }
    if (b === 'cancel') {
      if (pi.status !== 'requires_payment_method') throw new Rechazo(400, 'payment_intent_unexpected_state', pi.status);
      pi.status = 'canceled';
      avisar('payment_intent.canceled', pi);
    } else if (metodo === 'POST') mezclar(pi, q.metadata);
    return ver(pi, expandir);
  }
  if (recurso === 'checkout' && a === 'sessions') {
    if (!b && metodo === 'GET') return lista(url.pathname, deLaCuenta(paginas).filter((s) => !q.status || s.status === q.status));
    if (!b) {
      const total = Object.values(q.line_items).reduce((t, l) => t + Number(l.price_data.unit_amount) * Number(l.quantity ?? 1), 0);
      const id = nuevo('cs_test');
      const s = {
        id, object: 'checkout.session', mode: q.mode, status: 'open', payment_status: 'unpaid', url: `${AQUI}/pagina/${id}`, client_secret: null,
        amount_total: total, amount_subtotal: total, currency: 'eur', customer: null, customer_email: q.customer_email ?? null, customer_details: null,
        payment_intent: null, payment_method_types: Object.values(q.payment_method_types ?? { 0: 'card' }), metadata: q.metadata ?? {},
        success_url: q.success_url ?? null, cancel_url: q.cancel_url ?? null, expires_at: ahora() + 86400, created: ahora(), livemode: false,
        pid: q.payment_intent_data ?? {}, cuenta,
      };
      paginas.set(id, s);
      return s;
    }
    const s = suyo(paginas, b);
    if (c === 'expire') {
      if (s.status !== 'open') throw new Rechazo(400, 'checkout_session_not_open');
      Object.assign(s, { status: 'expired', url: null });
      avisar('checkout.session.expired', s);
    } else if (metodo === 'POST') mezclar(s, q.metadata);
    return s;
  }
  sinSimular.push(`${metodo} ${url.pathname}`);
  throw new Rechazo(404, 'ruta_no_simulada', `${metodo} ${url.pathname}`);
}

const servidor = http.createServer(async (req, res) => {
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  const url = new URL(req.url, AQUI);
  const dar = (estado, json) => { res.writeHead(estado, { 'content-type': 'application/json', 'request-id': nuevo('req') }); res.end(JSON.stringify(json)); };
  try {
    if (req.method === 'POST' && url.pathname === '/emails') {
      const correo = JSON.parse(cuerpo);
      const id = nuevo('correo');
      correos.push({ id, ...correo });
      return dar(200, { id });
    }
    if (url.pathname === '/control') return dar(200, { correos, sinSimular, cobros: [...cobros.values()], cargos: [...cargos.values()] });
    if (url.pathname.startsWith('/pagina/')) {
      const [, , id, pagar] = url.pathname.split('/');
      if (pagar) { const s = pagarPagina(id); res.writeHead(303, { location: s.success_url }); return res.end(); }
      const s = paginas.get(id);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html lang="es"><title>Pago simulado</title><meta name="viewport" content="width=device-width"><h1>Página de pago SIMULADA</h1>
        <p>${(s.amount_total / 100).toFixed(2)} € · ${s.payment_method_types.join(', ')}</p><form method="post" action="/pagina/${id}/pagar"><button>Pagar con Bizum (simulado)</button></form>`);
    }
    const cuenta = req.headers['stripe-account'] ?? '';
    const clave = req.method === 'POST' && req.headers['idempotency-key'] ? `${cuenta}|${req.headers['idempotency-key']}` : null;
    const huella = `${url.pathname}|${cuerpo}`;
    const previa = clave && claves.get(clave);
    if (previa) {
      return previa.huella === huella ? dar(200, previa.json)
        : dar(400, { error: { type: 'idempotency_error', message: 'Misma clave con otros parámetros' } });
    }
    const json = structuredClone(atender(req.method, url, leer(req.method === 'GET' ? url.search : cuerpo), cuenta));
    if (clave) claves.set(clave, { huella, json });
    dar(200, json);
  } catch (e) {
    if (!(e instanceof Rechazo)) console.error('simulador', e);
    dar(e.estado ?? 500, { error: { type: e.estado ? 'invalid_request_error' : 'api_error', code: e.code, message: e.message } });
  }
});
servidor.listen(PUERTO, () => console.log(`simulador en ${AQUI}`));
