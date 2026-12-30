import { test, before } from 'node:test';
import { quienPaga } from './clave-checkout-embebido.ts';
import { hashToken } from '../whatsapp-chat/enlaces.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  arrancarArnes, baseEnMemoria, comoAlumna, comoEstudio, cuerpoParaLaVersionDeStripeMock, ecoAlCrear, esperarDespues, fueraDeLocal, parametrosDe, peticiones, rechazadas,
  reiniciar, resumen, retocar, stripeMockEnMarcha, usarBase, SECRETO_WEBHOOK_CONNECT,
  type BaseMemoria, type Rpc,
} from './stripe-mock-arnes.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Las llamadas REALES del servidor a Stripe en los flujos de la alumna, contra
// `stripe-mock` (valida cada petición contra la OpenAPI de Stripe). Cómo lanzarlo
// y qué no comprueba: docs/STRIPE-MODO-TEST.md. Sin stripe-mock en marcha, las
// pruebas de flujos se saltan solas: la CI no depende de él.
// ─────────────────────────────────────────────────────────────────────────────
const enMarcha = await stripeMockEnMarcha();
const omitir = enMarcha ? false : 'stripe-mock no está en marcha (ver docs/STRIPE-MODO-TEST.md)';

// El arnés mismo (corre siempre, también sin stripe-mock).
test('arnés: `payment_method_types` se valida con el nombre de endive solo donde endive lo quitó', () => {
  const t = cuerpoParaLaVersionDeStripeMock;
  assert.deepEqual(t('/v1/checkout/sessions', 'mode=setup&payment_method_types[0]=card'), { cuerpo: 'mode=setup&allowed_payment_method_types[0]=card', traducido: true });
  assert.equal(t('/v1/payment_intents', 'payment_method_types%5B0%5D=sepa_debit&amount=1').cuerpo, 'allowed_payment_method_types%5B0%5D=sepa_debit&amount=1');
  assert.equal(t('/v1/payment_intents/pi_1/confirm', 'payment_method_types[0]=card').traducido, true);
  assert.equal(t('/v1/payment_links', 'payment_method_types[0]=card').traducido, false, 'en otras rutas sigue existiendo');
  assert.equal(t('/v1/checkout/sessions', 'payment_method_options[card][setup_future_usage]=off_session').traducido, false);
});

type Manejador = (req: never) => Promise<Response>;
let NextRequestCtor: new (url: string, init?: RequestInit) => unknown;

before(async () => {
  if (!enMarcha) return;
  await arrancarArnes();
  NextRequestCtor = (await import('next/server.js')).NextRequest as unknown as typeof NextRequestCtor;
});

async function llamar(h: Manejador, url: string, init: { method?: string; body?: unknown; texto?: string; headers?: Record<string, string> } = {}) {
  const req = new NextRequestCtor(`http://localhost:3001${url}`, {
    method: init.method ?? 'GET',
    headers: { ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : init.texto !== undefined ? { body: init.texto } : {}),
  });
  const res = await h(req as never);
  const texto = await res.text();
  let json: unknown = null;
  try { json = JSON.parse(texto); } catch { json = texto; }
  return { status: res.status, json: json as Record<string, unknown> };
}

const CUENTA = 'acct_1ArnesEstudio';
const STUDIO = 'studio-arnes';
const SOCIA = 'soc-arnes';
process.env.WHATSAPP_VINCULACION_FICHAS = SOCIA; // el enlace de pago exige ficha verificada y unida
const USUARIO = { userId: 'u-arnes', email: 'alumna@example.com' };
const CUSTOMER = 'cus_ArnesAlumna';
const BEARER = { authorization: 'Bearer token-de-prueba' };

const RPCS_BASE: Record<string, Rpc> = {
  reclamar_webhook_event: (args, db) => {
    const id = String(args.p_event_id);
    db.tablas.webhook_events ??= [];
    const fila = db.tablas.webhook_events.find(e => e.id === id);
    if (!fila) {
      db.tablas.webhook_events.push({ id, tipo: args.p_tipo, estado: 'procesando', reclamado_en: new Date().toISOString() });
      return { data: true, error: null };
    }
    if (fila.estado === 'fallido') {
      fila.estado = 'procesando';
      fila.reclamado_en = new Date().toISOString();
      return { data: true, error: null };
    }
    return { data: false, error: null };
  },
  completar_webhook_event: (args, db) => {
    const fila = db.tablas.webhook_events?.find(e => e.id === args.p_event_id);
    if (fila?.estado === 'procesando') fila.estado = 'completado';
    return { data: null, error: null };
  },
  fallar_webhook_event: (args, db) => {
    const fila = db.tablas.webhook_events?.find(e => e.id === args.p_event_id);
    if (fila?.estado === 'procesando') fila.estado = 'fallido';
    return { data: null, error: null };
  },
  guardar_cuenta_stripe_webhook: () => ({ data: null, error: null }),
  // Las tarifas del arnés se venden. La guardia cerrada, `null` y el error se prueban en venta-tarifa.test.ts.
  estado_venta_tarifa: () => ({ data: 'ABIERTA', error: null }),
};

function baseEstudio(extra: Record<string, Record<string, unknown>[]> = {}, socia: Record<string, unknown> = {}, rpcs: Record<string, Rpc> = {}): BaseMemoria {
  return baseEnMemoria({
    studios: [{ id: STUDIO, stripe_account_id: CUENTA, slug: 'estudio-arnes', nombre: 'Estudio Arnés', subscription_status: 'active', reembolsos_activos: true, reembolso_plazo_dias: 30, reembolso_solo_sin_usar: false }],
    socios: [{
      id: SOCIA, studio_id: STUDIO, auth_user_id: USUARIO.userId, nombre: 'Cliente', email: USUARIO.email,
      stripe_customer_id: CUSTOMER, stripe_payment_method_id: null, sepa_payment_method_id: null, sepa_mandate_id: null, metodo_pago_preferido: null,
      ...socia,
    }],
    ...extra,
  }, { ...RPCS_BASE, ...rpcs });
}

/** Lo de toda prueba: la base, la alumna, la cuenta del estudio que cobra y el eco de lo que se crea. */
function preparar(db: BaseMemoria) {
  reiniciar();
  usarBase(db);
  comoAlumna(USUARIO);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, id: CUENTA, charges_enabled: true } : undefined));
  ecoAlCrear('/v1/checkout/sessions', '/v1/payment_intents', '/v1/customers', '/v1/refunds', '/v1/customer_sessions');
  // stripe-mock devuelve `client_secret: null` en la sesión incrustada; Stripe la devuelve con él.
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/checkout/sessions' && j.ui_mode === 'embedded_page'
    ? { ...j, client_secret: `${String(j.id)}_secret_arnes`, status: 'open' } : undefined));
}

/** Lo que se ve si falla: las peticiones a Stripe y lo que la ruta leyó y escribió. */
function contexto(r: unknown, db: BaseMemoria): string {
  return `${JSON.stringify(r)}\n— Stripe —\n${resumen()}\n— base —\n  ${db.consultas.join('\n  ')}`;
}

function sinRechazos(r: unknown, db: BaseMemoria) {
  // `STRIPE_MOCK_DETALLE=1`: cada prueba cuenta qué le pidió a Stripe y qué contestó stripe-mock.
  if (process.env.STRIPE_MOCK_DETALLE === '1') console.log(resumen().replace(/^/gm, '    '));
  assert.deepEqual(rechazadas().map(p => `${p.metodo} ${p.ruta}: ${p.error}`), [], contexto(r, db));
  assert.deepEqual(fueraDeLocal(), [], 'nada sale de localhost');
}

function unaPeticion(metodo: string, ruta: string | RegExp, r: unknown, db: BaseMemoria) {
  const ps = peticiones(metodo, ruta);
  assert.equal(ps.length, 1, `se esperaba UNA ${metodo} ${ruta}\n${contexto(r, db)}`);
  return ps[0];
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Pagar un recibo pendiente desde Recibos / Mi plan
// ─────────────────────────────────────────────────────────────────────────────

test('1a · Recibos: pagar un recibo con el Checkout incrustado de la app', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-1', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota octubre', estado: 'PENDIENTE', es_renovacion: false, suscripcion_id: null }],
  });
  preparar(db);
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-1', origen: 'portal', modo: 'incrustado' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.ok(r.json.clientSecret, contexto(r, db));
  const p = unaPeticion('POST', '/v1/checkout/sessions', r, db);
  assert.equal(p.cuenta, CUENTA);
  assert.ok(p.idempotencia, 'con clave de idempotencia');
  const params = parametrosDe(p);
  assert.equal(params.mode, 'payment');
  assert.equal(params.ui_mode, 'embedded_page');
  assert.equal(params.redirect_on_completion, 'if_required');
  assert.ok(!('success_url' in params) && !('cancel_url' in params), 'la incrustada no lleva success_url/cancel_url');
  // Stripe exige ≥30 min desde que CREA la sesión (stripe-mock no lo mira): con margen.
  assert.ok(Number(params.expires_at) - Date.now() / 1000 > 31 * 60 - 5, `expires_at con margen: ${String(params.expires_at)}`);
  assert.equal(((params.line_items as Record<string, unknown>[])[0].price_data as Record<string, unknown>).unit_amount, 4500);
});

test('1b · Mi plan: renovar el plan (Checkout de Stripe, con Bizum pedido en una cuota)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-renov', studio_id: STUDIO, socio_id: SOCIA, importe: 60, concepto: 'Mensual noviembre', estado: 'PENDIENTE', es_renovacion: true, suscripcion_id: 'sus-arnes-1' }],
    suscripciones: [{ id: 'sus-arnes-1', studio_id: STUDIO, socio_id: SOCIA, plan_id: 'plan-mensual', estado: 'ACTIVA' }],
    planes_tarifa: [{ id: 'plan-mensual', studio_id: STUDIO, nombre: 'Mensual', precio: 60, activo: true, tipo: 'MENSUAL', matricula: 0, es_prueba: false }],
  });
  preparar(db);
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-renov', origen: 'portal', bizum: true }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const params = parametrosDe(unaPeticion('POST', '/v1/checkout/sessions', r, db));
  assert.ok(params.success_url && params.cancel_url, 'la hospedada lleva sus URL de vuelta');
  // Una cuota no se paga con Bizum aunque se pida: solo tarjeta, que queda guardada para renovar.
  assert.deepEqual(params.payment_method_types, ['card']);
  assert.equal(peticiones('GET', `/v1/accounts/${CUENTA}`).length, 0, 'ni siquiera pregunta si Bizum está activo');
});

test('1d · Recibos: una hoja abierta a punto de caducar no se devuelve; se cierra (mirando antes si se pagó) y se abre otra', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-vieja', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'PENDIENTE', es_renovacion: false, suscripcion_id: null, checkout_session_id: 'cs_test_ArnesCasiCaducada' }],
  });
  preparar(db);
  // La misma que se pediría (incrustada, de la titular, mismo importe y método)… con 5 min de vida.
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesCasiCaducada' ? {
    ...j, status: 'open', payment_status: 'unpaid', amount_total: 4500, ui_mode: 'embedded_page', payment_method_types: ['card'],
    client_secret: 'cs_test_ArnesCasiCaducada_secret_x', expires_at: Math.floor(Date.now() / 1000) + 5 * 60,
    metadata: { studioId: STUDIO, reciboId: 'rec-arnes-vieja', pagadorVerificado: '1' },
  } : undefined));
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesCasiCaducada/expire' ? { ...j, status: 'expired', payment_status: 'unpaid' } : undefined));
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-vieja', origen: 'portal', modo: 'incrustado' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.notEqual(r.json.clientSecret, 'cs_test_ArnesCasiCaducada_secret_x', 'no le da la que caduca en 5 min');
  // La ruta la lee, y el cierre la vuelve a mirar ANTES de cerrarla (por si se acaba de pagar).
  assert.equal(peticiones('GET', '/v1/checkout/sessions/cs_test_ArnesCasiCaducada').length, 2, contexto(r, db));
  unaPeticion('POST', '/v1/checkout/sessions/cs_test_ArnesCasiCaducada/expire', r, db);
  unaPeticion('POST', '/v1/checkout/sessions', r, db);
});

test('1e · Recibos: la que caducaba se acaba de pagar mientras se cerraba: ni se cierra ni se abre otra (nunca dos cobros)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-carrera', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'PENDIENTE', es_renovacion: false, suscripcion_id: null, checkout_session_id: 'cs_test_ArnesCarrera' }],
  });
  preparar(db);
  // Abierta y a punto de caducar en las dos primeras lecturas; pagada en la de después del intento de cierre.
  let lecturas = 0;
  retocar((p, j) => {
    if (p.metodo !== 'GET' || p.ruta !== '/v1/checkout/sessions/cs_test_ArnesCarrera') return undefined;
    lecturas++;
    return {
      ...j, status: lecturas <= 2 ? 'open' : 'complete', payment_status: lecturas <= 2 ? 'unpaid' : 'paid', amount_total: 4500,
      ui_mode: 'embedded_page', payment_method_types: ['card'], client_secret: 'cs_test_ArnesCarrera_secret_x',
      expires_at: Math.floor(Date.now() / 1000) + 3 * 60, metadata: { studioId: STUDIO, reciboId: 'rec-arnes-carrera', pagadorVerificado: '1' },
    };
  });
  // Stripe no deja cerrarla: se está pagando.
  retocar((p) => (p.metodo === 'POST' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesCarrera/expire'
    ? { __estado: 400, error: { type: 'invalid_request_error', message: 'This Checkout Session is not in an expirable state.' } } : undefined));
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-carrera', origen: 'portal', modo: 'incrustado' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 409, contexto(r, db));
  assert.equal(peticiones('POST', '/v1/checkout/sessions').length, 0, 'no se abre otra sesión');
  assert.equal(db.tablas.recibos[0].checkout_session_id, 'cs_test_ArnesCarrera');
});

test('1f · Recibos: el conciliador suelta la sesión caducada entre el cierre y el guardado: se guarda la nueva igual', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-concil', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'PENDIENTE', es_renovacion: false, suscripcion_id: null, checkout_session_id: 'cs_test_ArnesConcil' }],
  });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesConcil' ? {
    ...j, status: 'open', payment_status: 'unpaid', amount_total: 4500, ui_mode: 'embedded_page', payment_method_types: ['card'],
    client_secret: 'cs_test_ArnesConcil_secret_x', expires_at: Math.floor(Date.now() / 1000) + 2 * 60,
    metadata: { studioId: STUDIO, reciboId: 'rec-arnes-concil', pagadorVerificado: '1' },
  } : undefined));
  // Al cerrarla, el conciliador (en paralelo) ya la ha soltado del recibo.
  retocar((p, j) => {
    if (p.metodo !== 'POST' || p.ruta !== '/v1/checkout/sessions/cs_test_ArnesConcil/expire') return undefined;
    db.tablas.recibos[0].checkout_session_id = null;
    return { ...j, status: 'expired', payment_status: 'unpaid' };
  });
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-concil', origen: 'portal', modo: 'incrustado' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const nueva = unaPeticion('POST', '/v1/checkout/sessions', r, db);
  assert.ok(nueva);
  assert.equal(r.json.checkoutSessionId, db.tablas.recibos[0].checkout_session_id, 'la nueva queda guardada en el recibo');
  assert.equal(peticiones('POST', /\/expire$/).length, 1, 'y no se cierra la nueva');
});

test('1c · Recibos: con una sesión anterior abierta por otro importe, la cierra antes de abrir otra', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-previa', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'PENDIENTE', es_renovacion: false, suscripcion_id: null, checkout_session_id: 'cs_test_ArnesPrevia' }],
  });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesPrevia'
    ? { ...j, status: 'open', payment_status: 'unpaid', amount_total: 4000, ui_mode: 'embedded_page', payment_method_types: ['card'], metadata: { studioId: STUDIO, reciboId: 'rec-arnes-previa' } } : undefined));
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesPrevia/expire' ? { ...j, status: 'expired', payment_status: 'unpaid' } : undefined));
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, reciboId: 'rec-arnes-previa', origen: 'portal', modo: 'incrustado' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.equal(unaPeticion('POST', '/v1/checkout/sessions/cs_test_ArnesPrevia/expire', r, db).cuenta, CUENTA);
  unaPeticion('POST', '/v1/checkout/sessions', r, db);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Comprar en la Tienda: bono, cuota y clase suelta
// ─────────────────────────────────────────────────────────────────────────────

const PLANES = [
  { id: 'plan-bono', studio_id: STUDIO, nombre: 'Bono 10', precio: 90, activo: true, tipo: 'BONO', matricula: 0, es_prueba: false },
  { id: 'plan-mensual', studio_id: STUDIO, nombre: 'Mensual', precio: 60, activo: true, tipo: 'MENSUAL', matricula: 0, es_prueba: false },
  { id: 'plan-suelta', studio_id: STUDIO, nombre: 'Clase suelta', precio: 15, activo: true, tipo: 'BONO', sesiones: 1, matricula: 0, es_prueba: false },
];

for (const caso of [
  { nombre: '2a · Tienda: comprar un bono', planId: 'plan-bono', centimos: 9000, usoFuturo: false },
  { nombre: '2b · Tienda: contratar una cuota mensual (guarda la tarjeta para renovar)', planId: 'plan-mensual', centimos: 6000, usoFuturo: true },
]) {
  test(caso.nombre, { skip: omitir }, async () => {
    const db = baseEstudio({ planes_tarifa: PLANES });
    preparar(db);
    const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
    const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
      method: 'POST', body: { studioId: STUDIO, planId: caso.planId, socioId: SOCIA }, headers: { ...BEARER, origin: 'http://localhost:3001' },
    });
    sinRechazos(r, db);
    assert.equal(r.status, 200, contexto(r, db));
    assert.ok(r.json.clientSecret, contexto(r, db));
    const p = unaPeticion('POST', '/v1/payment_intents', r, db);
    assert.equal(p.cuenta, CUENTA);
    assert.ok(p.idempotencia);
    const params = parametrosDe(p);
    assert.equal(params.amount, caso.centimos);
    assert.equal(params.customer, CUSTOMER);
    assert.equal(params.setup_future_usage === 'off_session', caso.usoFuturo, contexto(r, db));
  });
}

/** `evaluar_reserva`: sin plan que la cubra y con sitio, que es cuando se le vende la clase. */
const evaluarSinPlanConSitio: Rpc = (a) => ({
  data: (a.p_opciones as { exigir_entitlement?: boolean }).exigir_entitlement
    ? { puede: false, codigo: 'sin-plan' }
    : { puede: true, estado: 'CONFIRMADA', pagador: { origen: 'ninguno' } },
  error: null,
});

test('2c · Tienda: pagar una clase suelta', { skip: omitir }, async () => {
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const db = baseEstudio({
    planes_tarifa: PLANES,
    sesiones: [{ id: 'ses-arnes-1', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
    plan_tipos_clase: [],
  }, {}, { evaluar_reserva: evaluarSinPlanConSitio });
  preparar(db);
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-suelta', socioId: SOCIA, sesionId: 'ses-arnes-1', aceptaCondiciones: true }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const params = parametrosDe(unaPeticion('POST', '/v1/payment_intents', r, db));
  assert.equal(params.amount, 1500);
});

// I-040: nada que caduque antes del día de la clase se ofrece ni se cobra para ella.
for (const [ruta, extra] of [
  ['checkout-embebido', {}],
  ['checkout', { socioEmail: USUARIO.email, bizum: true, origen: 'portal' }],
] as const) {
  test(`2c-${ruta} · una suelta que caduca antes de la clase no se cobra; si llega al día, sí`, { skip: omitir }, async () => {
    for (const [validez_dias, esperado] of [[1, 409], [3, 200]] as const) {
      const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
      const db = baseEstudio({
        planes_tarifa: PLANES.map(x => (x.id === 'plan-suelta' ? { ...x, validez_dias } : x)),
        sesiones: [{ id: 'ses-caduca', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
        plan_tipos_clase: [],
      }, {}, { evaluar_reserva: evaluarSinPlanConSitio });
      preparar(db);
      retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
      const { POST } = ruta === 'checkout'
        ? await import('../../app/api/stripe/checkout/route.ts')
        : await import('../../app/api/public/checkout-embebido/route.ts');
      const r = await llamar(POST as Manejador, ruta === 'checkout' ? '/api/stripe/checkout' : '/api/public/checkout-embebido', {
        method: 'POST', body: { studioId: STUDIO, planId: 'plan-suelta', socioId: SOCIA, sesionId: 'ses-caduca', aceptaCondiciones: true, ...extra }, headers: BEARER,
      });
      sinRechazos(r, db);
      assert.equal(r.status, esperado, contexto(r, db));
      const cobros = [...peticiones('POST', '/v1/payment_intents'), ...peticiones('POST', '/v1/checkout/sessions')];
      if (esperado === 409) {
        assert.equal(r.json.codigo, 'caduca-antes');
        assert.equal(cobros.length, 0, 'sin ningún cobro creado');
      } else assert.equal(cobros.length, 1, contexto(r, db));
    }
  });
}

test('2d · Tienda: pagar con Bizum (Checkout de Stripe con tarjeta y Bizum)', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, socioEmail: USUARIO.email, bizum: true, origen: 'portal' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const p = unaPeticion('POST', '/v1/checkout/sessions', r, db);
  assert.deepEqual(parametrosDe(p).payment_method_types, ['card', 'bizum']);
});

// I-082: con clase concreta la clave no lleva el minuto. Si se iban cerrando las sesiones de ese intento, a la quinta
// la ruta se rendía (503) y seguía igual mientras Stripe recordara las claves: sin Bizum para esa clase.
test('2aa · Bizum de una clase: tras 5 sesiones ya cerradas del mismo intento, se crea una nueva y se entrega', { skip: omitir }, async () => {
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const db = baseEstudio({
    planes_tarifa: PLANES,
    sesiones: [{ id: 'ses-arnes-5', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
    plan_tipos_clase: [],
  }, {}, { evaluar_reserva: evaluarSinPlanConSitio });
  preparar(db);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
  let creadas = 0;
  retocar((p, j) => {
    if (p.metodo !== 'POST' || p.ruta !== '/v1/checkout/sessions') return undefined;
    creadas += 1;
    return creadas <= 5
      ? { ...j, id: `cs_test_ArnesCerrada${creadas}`, status: 'open', url: `https://checkout.stripe.com/cerrada${creadas}`, __repetida: true }
      : { ...j, id: 'cs_test_ArnesNueva', status: 'open', url: 'https://checkout.stripe.com/nueva' };
  });
  retocar((p, j) => (p.metodo === 'GET' && p.ruta.startsWith('/v1/checkout/sessions/cs_test_ArnesCerrada') ? { ...j, status: 'expired', payment_status: 'unpaid' } : undefined));
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-suelta', socioId: SOCIA, socioEmail: USUARIO.email, sesionId: 'ses-arnes-5', bizum: true, aceptaCondiciones: true, origen: 'portal' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.equal(r.json.url, 'https://checkout.stripe.com/nueva', 'nunca la de una sesión cerrada');
  const claves = peticiones('POST', '/v1/checkout/sessions').map(p => p.idempotencia);
  assert.equal(claves.length, 6, contexto(r, db));
  assert.equal(new Set(claves).size, 6, 'cada sesión cerrada da una clave distinta');
});

/** Bizum de una clase con un Stripe que recuerda: misma clave → la sesión de antes; su estado, el de ahora. */
async function bizumDeClaseConMemoria(claseId: string, compra: { planId?: string; conFicha?: boolean; matriculaGratis?: boolean } = {}) {
  const { planId = 'plan-suelta', conFicha = true, matriculaGratis = false } = compra;
  // Cada vez que se devuelve una plaza de matrícula gratis: con la clave de una sesión o sin clave.
  const devueltas: string[] = [];
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const db = baseEstudio({
    planes_tarifa: [...PLANES, { ...PLANES[2], id: 'plan-puntual', tipo: 'PUNTUAL' }].map(x => (matriculaGratis ? { ...x, matricula: 30 } : x)),
    sesiones: [{ id: claseId, studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
    plan_tipos_clase: [],
  }, {}, {
    evaluar_reserva: evaluarSinPlanConSitio,
    reservar_matricula: () => ({ data: 0, error: null }),
    liberar_cupo_matricula: () => { devueltas.push('sin clave'); return { data: null, error: null }; },
    liberar_cupo_matricula_una_vez: (a: Record<string, unknown>) => { devueltas.push(String(Object.values(a).find(v => String(v).startsWith('cs_')))); return { data: true, error: null }; },
  });
  preparar(db);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
  const porClave = new Map<string, string>();
  const estados = new Map<string, 'open' | 'expired' | 'complete'>();
  // Lo que Stripe enseña al LISTAR: la metadata y el correo con los que se creó cada sesión.
  const creadas = new Map<string, { metadata: Record<string, string>; customer_email: string | null }>();
  const lista = { vacia: false };
  const alCrear: { antes?: () => void } = {};
  retocar((p, j) => {
    if (p.metodo === 'GET' && p.ruta === '/v1/checkout/sessions') {
      const status = p.params.get('status');
      const data = lista.vacia ? [] : [...estados].filter(([, e]) => e === status)
        .map(([id]) => ({ id, object: 'checkout.session', status, payment_status: status === 'complete' ? 'paid' : 'unpaid', ...creadas.get(id) }));
      return { ...j, data, has_more: false };
    }
    const id = p.ruta.split('/')[4];
    if (p.metodo === 'GET' && id && estados.has(id)) return { ...j, ...creadas.get(id), id, url: `https://checkout.stripe.com/${id}`, status: estados.get(id), payment_status: estados.get(id) === 'complete' ? 'paid' : 'unpaid' };
    if (p.metodo === 'POST' && id && estados.has(id) && p.ruta.endsWith('/expire')) {
      estados.set(id, 'expired');
      return { ...j, id, status: 'expired', payment_status: 'unpaid' };
    }
    if (p.metodo !== 'POST' || p.ruta !== '/v1/checkout/sessions') return undefined;
    alCrear.antes?.();
    const antes = porClave.get(p.idempotencia!);
    const sesion = antes ?? `cs_test_ArnesG${porClave.size + 1}`;
    porClave.set(p.idempotencia!, sesion);
    if (!antes) {
      estados.set(sesion, 'open');
      const metadata = Object.fromEntries([...p.params].flatMap(([k, v]) => (/^metadata\[(.+)\]$/.test(k) ? [[k.slice(9, -1), v]] : [])));
      creadas.set(sesion, { metadata, customer_email: p.params.get('customer_email') });
    }
    return { ...j, id: sesion, status: 'open', url: `https://checkout.stripe.com/${sesion}`, ...(antes ? { __repetida: true } : {}) };
  });
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const pedir = () => llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, planId, ...(conFicha ? { socioId: SOCIA } : {}), socioEmail: conFicha ? USUARIO.email : 'sin.ficha@example.com', sesionId: claseId, intentoDePago: 'navegador-del-arnes-0001', bizum: true, aceptaCondiciones: true, origen: 'portal' }, headers: conFicha ? BEARER : {},
  });
  /** Pide y abandona: `n` sesiones cerradas del mismo intento. */
  const cerradas = async (n: number) => {
    for (let i = 0; i < n; i++) {
      const r = await pedir();
      assert.equal(r.status, 200, contexto(r, db));
      for (const [s, e] of estados) if (e === 'open') estados.set(s, 'expired');
    }
  };
  const cerrarAbiertas = () => { for (const [s, e] of estados) if (e === 'open') estados.set(s, 'expired'); };
  const abiertas = () => [...estados.values()].filter(e => e === 'open').length;
  return { db, pedir, cerradas, cerrarAbiertas, abiertas, estados, creadas, lista, alCrear, devueltas };
}

/** Dos a la vez: una se la lleva y la otra espera su turno (`pago-preparandose`); al volver a pedirla es la MISMA. */
async function dosALaVez(s: Awaited<ReturnType<typeof bizumDeClaseConMemoria>>) {
  const r = await Promise.all([s.pedir(), s.pedir()]);
  sinRechazos(r, s.db);
  assert.deepEqual(r.map(x => x.status).sort(), [200, 409], contexto(r, s.db));
  assert.equal(r.find(x => x.status === 409)!.json.codigo, 'pago-preparandose', contexto(r, s.db));
  const primera = r.find(x => x.status === 200)!;
  const otraVez = await s.pedir();
  assert.equal(otraVez.json.url, primera.json.url, contexto(otraVez, s.db));
  return primera;
}

test('2ab · dos peticiones a la vez tras 6 sesiones cerradas: la misma sesión nueva, una sola abierta', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-6');
  await s.cerradas(6);
  await dosALaVez(s);
  assert.equal(s.estados.size, 7, 'entre las dos solo se crea una');
  assert.deepEqual([...s.estados.values()].filter(e => e !== 'expired'), ['open']);
});

test('2ac · el pago ya se completó, tras 6 sesiones cerradas: 409 y no se crea otra, tampoco con dos a la vez', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-7');
  await s.cerradas(6);
  assert.equal((await s.pedir()).status, 200);
  s.estados.set('cs_test_ArnesG7', 'complete');
  const [a, b] = await Promise.all([s.pedir(), s.pedir()]);
  assert.deepEqual([a.status, b.status], [409, 409], contexto([a, b], s.db));
  assert.deepEqual([a.json.url, b.json.url], [undefined, undefined]);
  assert.equal(s.estados.size, 7, contexto([a, b], s.db));
});

// I-082: cada sesión cerrada cuesta dos llamadas. A la vigésima ya no se recorre más: la clave sale de todas las cerradas.
test('2ad · con 20 sesiones cerradas y sin poder verlas en la lista: 503, sin sesión nueva y con un coste acotado', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-8');
  await s.cerradas(20);
  s.lista.vacia = true;
  const antes = peticiones('POST', '/v1/checkout/sessions').length + peticiones('GET', /^\/v1\/checkout\/sessions\/cs_/).length;
  const r = await s.pedir();
  assert.equal(r.status, 503, contexto(r, s.db));
  assert.equal(s.estados.size, 20);
  const llamadas = peticiones('POST', '/v1/checkout/sessions').length + peticiones('GET', /^\/v1\/checkout\/sessions\/cs_/).length - antes;
  assert.equal(llamadas, 41, 'veinte creaciones repetidas y veinte consultas, más la de su intención de pago');
});

test('2ae · con 20 sesiones cerradas o más no hay tope: dos a la vez dan la misma sesión nueva, y otra cuando esa se cierra', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-9');
  await s.cerradas(20);
  const a = await dosALaVez(s);
  assert.equal(s.estados.size, 21, 'entre las dos solo se crea una');
  assert.equal((await s.pedir()).json.url, a.json.url, 'abierta: se devuelve la misma');
  assert.equal(s.estados.size, 21);
  for (let i = 0; i < 3; i++) {
    s.cerrarAbiertas();
    const r = await s.pedir();
    assert.equal(r.status, 200, contexto(r, s.db));
    assert.equal(s.estados.size, 22 + i);
    assert.deepEqual([...s.estados.values()].filter(e => e !== 'expired'), ['open']);
  }
});

test('2af · con 20 sesiones cerradas y otra posterior ya pagada: 409, y no se crea ninguna más', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-10');
  await s.cerradas(20);
  assert.equal((await s.pedir()).status, 200);
  s.estados.set('cs_test_ArnesG21', 'complete');
  const [a, b] = await Promise.all([s.pedir(), s.pedir()]);
  assert.deepEqual([a.status, b.status], [409, 409], contexto([a, b], s.db));
  assert.equal(s.estados.size, 21, contexto([a, b], s.db));
});

test('2ag · las sesiones cerradas de otra persona o de otra clase no sirven para saltar el tope', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-11');
  await s.cerradas(20);
  for (const c of s.creadas.values()) c.metadata.sesionId = 'ses-de-otra';
  const r = await s.pedir();
  assert.equal(r.status, 503, contexto(r, s.db));
  assert.equal(s.estados.size, 20);
});

for (const [n, compra] of [
  { nombre: 'clase suelta puntual, con ficha', planId: 'plan-puntual' },
  { nombre: 'clase suelta puntual, sin ficha', planId: 'plan-puntual', conFicha: false },
  { nombre: 'bono de una clase, sin ficha', conFicha: false },
  { nombre: 'bono de una clase, con ficha' },
].entries()) {
  test(`2ah · ${compra.nombre}: otra sesión cerrada con la nueva aún abierta no deja dos pagables`, { skip: omitir }, async () => {
    const s = await bizumDeClaseConMemoria(`ses-arnes-12-${n}`, compra);
    await s.cerradas(20);
    assert.equal((await s.pedir()).status, 200);
    assert.equal(s.abiertas(), 1);
    // La misma persona abre la de tarjeta, y esa se cierra: cambia el conjunto de cerradas.
    s.estados.set('cs_test_ArnesTarjeta', 'expired');
    s.creadas.set('cs_test_ArnesTarjeta', s.creadas.get('cs_test_ArnesG1')!);
    const r = await s.pedir();
    assert.equal(r.status, 200, contexto(r, s.db));
    assert.equal(s.abiertas(), 1, 'la anterior queda caducada');
  });
}

test('2ai · se paga otra sesión mientras se crea la nueva: 409, y la nueva no queda pagable', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-13', { planId: 'plan-puntual' });
  await s.cerradas(20);
  // Listados de ESTE intento: los veinte de antes también miran sus otras sesiones al terminar.
  const listados = peticiones('GET', '/v1/checkout/sessions').length;
  s.alCrear.antes = () => { if (s.estados.size === 20 && peticiones('GET', '/v1/checkout/sessions').length > listados) s.estados.set('cs_test_ArnesG20', 'complete'); };
  const r = await s.pedir();
  assert.equal(r.status, 409, contexto(r, s.db));
  assert.equal(s.abiertas(), 0);
});

test('2aj · matrícula gratis y la sesión nueva se descarta: su plaza vuelve una sola vez, con la clave de esa sesión', { skip: omitir }, async () => {
  const s = await bizumDeClaseConMemoria('ses-arnes-14', { planId: 'plan-puntual', matriculaGratis: true });
  await s.cerradas(20);
  // Listados de ESTE intento: los veinte de antes también miran sus otras sesiones al terminar.
  const listados = peticiones('GET', '/v1/checkout/sessions').length;
  s.alCrear.antes = () => { if (s.estados.size === 20 && peticiones('GET', '/v1/checkout/sessions').length > listados) s.estados.set('cs_test_ArnesG20', 'complete'); };
  s.devueltas.length = 0;
  const r = await s.pedir();
  assert.equal(r.status, 409, contexto(r, s.db));
  assert.equal(s.creadas.get('cs_test_ArnesG21')?.metadata.cupoMatriculaReservado, '1');
  assert.deepEqual(s.devueltas, ['cs_test_ArnesG21']);
});

// I-051: la pestaña de planes pedía Bizum sin que nadie lo eligiera, y un estudio sin Bizum no vendía.
for (const caso of [
  { nombre: '2o · Bizum si lo hay, y lo hay: tarjeta y Bizum', estado: 'active', cuerpo: { bizumSiHay: true }, metodos: ['card', 'bizum'] },
  { nombre: '2p · Bizum si lo hay, y no está activo: se cobra con tarjeta', estado: 'inactive', cuerpo: { bizumSiHay: true }, metodos: ['card'] },
  { nombre: '2q · «Pagar con Bizum» sin tenerlo activo: se le dice, y no se crea ningún cobro', estado: 'inactive', cuerpo: { bizum: true }, metodos: null },
]) {
  test(caso.nombre, { skip: omitir }, async () => {
    const db = baseEstudio({ planes_tarifa: PLANES });
    preparar(db);
    retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: caso.estado } } : undefined));
    const { POST } = await import('../../app/api/stripe/checkout/route.ts');
    const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
      method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, socioEmail: USUARIO.email, origen: 'portal', ...caso.cuerpo }, headers: BEARER,
    });
    sinRechazos(r, db);
    if (!caso.metodos) {
      assert.equal(r.status, 409, contexto(r, db));
      assert.equal(peticiones('POST', '/v1/checkout/sessions').length, 0, contexto(r, db));
      return;
    }
    assert.equal(r.status, 200, contexto(r, db));
    assert.deepEqual(parametrosDe(unaPeticion('POST', '/v1/checkout/sessions', r, db)).payment_method_types, caso.metodos);
  });
}

test('I-051: quien elige Bizum lo pide con `bizum`; quien solo viene a pagar, con `bizumSiHay`', () => {
  const leer = (ruta: string) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
  const pagina = leer('app/reservar/[slug]/page.tsx');
  assert.equal(pagina.match(/^\s*bizum: true,/gm)?.length, 1, 'solo el botón «Pagar con Bizum» sin sesión');
  assert.equal(pagina.match(/^\s*bizumSiHay: true,/gm)?.length, 1, 'la pestaña de planes');
  assert.match(leer('lib/student/pagos-acciones.ts'), /origen: 'portal', bizumSiHay: true/);
  assert.match(leer('lib/student/comprar.ts'), /bizum: true,/);
  assert.match(leer('lib/widget/usar-datos-widget.ts'), /bizum: true,/);
});

test('2e · Tienda: un cliente sin Customer en el estudio (se crea, con su clave)', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES }, { stripe_customer_id: null });
  preparar(db);
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-mensual', socioId: SOCIA }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const c = unaPeticion('POST', '/v1/customers', r, db);
  assert.ok(c.idempotencia?.endsWith(':customer'));
  assert.equal(parametrosDe(unaPeticion('POST', '/v1/payment_intents', r, db)).customer, db.tablas.socios[0].stripe_customer_id);
});

test('2f · Tienda: volver atrás y pagar otra vez cancela el cobro anterior de esa pantalla', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  const secreto = 'pi_ArnesAnterior_secret_abc';
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesAnterior' ? {
    ...j, client_secret: secreto, status: 'requires_payment_method',
    metadata: { origen: 'plan_web_embebido', studioId: STUDIO, socioId: SOCIA, planId: 'plan-bono' },
  } : undefined));
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/payment_intents/pi_ArnesAnterior/cancel' ? { ...j, status: 'canceled', metadata: {} } : undefined));
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, pagoAnterior: secreto }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const cancel = unaPeticion('POST', '/v1/payment_intents/pi_ArnesAnterior/cancel', r, db);
  assert.equal(parametrosDe(cancel).cancellation_reason, 'requested_by_customer');
  unaPeticion('POST', '/v1/payment_intents', r, db);
});

test('2g · Tienda sin cuenta (invitada) paga una clase: Customer de invitada y su nombre aparte', { skip: omitir }, async () => {
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const db = baseEstudio({
    planes_tarifa: PLANES,
    sesiones: [{ id: 'ses-arnes-2', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null }],
    plan_tipos_clase: [],
  }, {}, { aforo_efectivo: () => ({ data: 10, error: null }), evaluar_reserva: evaluarSinPlanConSitio });
  preparar(db);
  comoAlumna(null);
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST',
    body: { studioId: STUDIO, planId: 'plan-suelta', sesionId: 'ses-arnes-2', socioEmail: 'invitada@example.com', socioNombre: 'Invitada', socioTelefono: '+34600000000', aceptaCondiciones: true },
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.ok(unaPeticion('POST', '/v1/customers', r, db).idempotencia?.endsWith(':customer-v3'));
  unaPeticion('POST', /^\/v1\/customers\/[^/]+$/, r, db);
  const pi = parametrosDe(unaPeticion('POST', '/v1/payment_intents', r, db));
  assert.equal(pi.amount, 1500);
});

test('2h · Alta mínima: la invitada paga con solo nombre y correo (sin teléfono), sin cobro real', { skip: omitir }, async () => {
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const db = baseEstudio({
    planes_tarifa: PLANES,
    sesiones: [{ id: 'ses-arnes-3', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null }],
    plan_tipos_clase: [],
  }, {}, { aforo_efectivo: () => ({ data: 10, error: null }), evaluar_reserva: evaluarSinPlanConSitio });
  preparar(db);
  comoAlumna(null);
  // Al leerlo, Stripe devuelve el cobro con la metadata con la que se creó; stripe-mock, no.
  let marcas: Record<string, string> = {};
  retocar((p, j) => {
    if (p.ruta === '/v1/payment_intents' && p.metodo === 'POST') marcas = Object.fromEntries([...p.params].flatMap(([k, v]) => (/^metadata\[(.+)\]$/.test(k) ? [[k.slice(9, -1), v]] : [])));
    return p.metodo === 'GET' && p.ruta.startsWith('/v1/payment_intents/') ? { ...j, metadata: marcas } : undefined;
  });
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  for (const telefono of [undefined, '']) {
    const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
      method: 'POST',
      body: { studioId: STUDIO, planId: 'plan-suelta', sesionId: 'ses-arnes-3', socioEmail: 'invitada-minima@example.com', socioNombre: 'Invitada', intentoDePago: 'navegador-del-arnes-0001', ...(telefono === undefined ? {} : { socioTelefono: telefono }), aceptaCondiciones: true },
    });
    sinRechazos(r, db);
    assert.equal(r.status, 200, contexto(r, db));
    assert.equal(parametrosDe(unaPeticion('POST', '/v1/customers', r, db)).phone, undefined, 'sin teléfono no se manda `phone` a Stripe');
    assert.equal(parametrosDe(unaPeticion('POST', '/v1/payment_intents', r, db)).amount, 1500);
  }
});

// ── 2i–2l · Un bono SIN clase: una compra viva por persona y plan (compras_plan_abiertas) ──
// Antes la clave llevaba el minuto: el mismo bono desde otro dispositivo, en otro minuto,
// era un SEGUNDO cobro pagable. Cada prueba: el contexto A (móvil) compra, y el B (otro
// dispositivo, sin el client_secret de A) vuelve a pedirlo 61 s después.

/** Cada creación, un cobro con id propio (stripe-mock devuelve siempre el mismo); su GET, con el estado que se le diga. */
function cobrosConEstado(estados: Record<string, string>) {
  let n = 0;
  retocar((p, j) => {
    if (p.metodo === 'POST' && p.ruta === '/v1/payment_intents') {
      const id = `pi_ArnesCompra${++n}`;
      return { ...j, id, client_secret: `${id}_secret_arnes`, status: 'requires_payment_method' };
    }
    const m = p.metodo === 'GET' && /^\/v1\/payment_intents\/(pi_ArnesCompra\d+)$/.exec(p.ruta);
    if (m) return { ...j, id: m[1], client_secret: `${m[1]}_secret_arnes`, status: estados[m[1]] ?? 'requires_payment_method', amount: 9000, latest_charge: null };
    return undefined;
  });
}

async function comprarBono(desfaseMs = 0, mas: Record<string, unknown> = {}) {
  const ahora = Date.now;
  if (desfaseMs) Date.now = () => ahora() + desfaseMs;
  try {
    const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
    return await llamar(POST as Manejador, '/api/public/checkout-embebido', {
      method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, ...mas }, headers: BEARER,
    });
  } finally {
    Date.now = ahora;
  }
}

const filasCompra = (db: BaseMemoria) => (db.tablas.compras_plan_abiertas ?? []) as Record<string, unknown>[];

test('2i · Bono sin clase: reintentar la MISMA compra desde otro contexto y en otro minuto no crea otro cobro', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  cobrosConEstado({});
  const a = await comprarBono();
  sinRechazos(a, db);
  assert.equal(a.status, 200, contexto(a, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 1);
  const idem = peticiones('POST', '/v1/payment_intents')[0].idempotencia ?? '';
  assert.match(idem, /^checkout-embebido-plan-v1-cpa-/, 'la clave es la fila, no el minuto');
  assert.equal(filasCompra(db).length, 1);
  assert.equal(filasCompra(db)[0].payment_intent_id, 'pi_ArnesCompra1');

  const b = await comprarBono(61_000);
  sinRechazos(b, db);
  assert.equal(b.status, 200, contexto(b, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 1, `B no debe crear un segundo cobro\n${contexto(b, db)}`);
  assert.equal(b.json.clientSecret, a.json.clientSecret, 'B recibe el MISMO cobro que A');
  assert.equal(b.json.total, 90);
  assert.equal(filasCompra(db).length, 1);
});

test('2j · Bono sin clase: A ya pagó y el webhook no lo ha entregado: B no paga otra vez', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  cobrosConEstado({ pi_ArnesCompra1: 'succeeded' });
  assert.equal((await comprarBono()).status, 200);
  const b = await comprarBono(61_000);
  sinRechazos(b, db);
  assert.equal(b.status, 409, contexto(b, db));
  assert.equal(b.json.codigo, 'pago-en-curso');
  assert.equal(b.json.clientSecret, undefined);
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 1, contexto(b, db));
});

test('2k · Bono sin clase: con la compra anterior ENTREGADA, comprar otro bono sí funciona', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES, recibos: [] });
  preparar(db);
  cobrosConEstado({ pi_ArnesCompra1: 'succeeded' });
  assert.equal((await comprarBono()).status, 200);
  // El webhook la entregó: su recibo, con el id que deriva del cobro.
  db.tablas.recibos.push({ id: 'rec-web-ArnesCompra1', studio_id: STUDIO });
  const b = await comprarBono(61_000);
  sinRechazos(b, db);
  assert.equal(b.status, 200, contexto(b, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 2, 'la segunda compra legítima tiene su propio cobro');
  assert.equal(b.json.clientSecret, 'pi_ArnesCompra2_secret_arnes');
  assert.deepEqual(filasCompra(db).map(f => [f.estado, f.payment_intent_id]), [['CERRADA', 'pi_ArnesCompra1'], ['ABIERTA', 'pi_ArnesCompra2']]);
  const claves = peticiones('POST', '/v1/payment_intents').map(p => p.idempotencia);
  assert.notEqual(claves[0], claves[1], 'otra compra, otra clave');
});

test('2l · Bono sin clase: con la compra anterior CANCELADA, comprar otra vez sí funciona', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  cobrosConEstado({ pi_ArnesCompra1: 'canceled' });
  assert.equal((await comprarBono()).status, 200);
  const b = await comprarBono(61_000);
  sinRechazos(b, db);
  assert.equal(b.status, 200, contexto(b, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 2);
  assert.equal(peticiones('POST', /\/cancel$/).length, 0, 'un cobro ya cancelado no se vuelve a cancelar');
  assert.deepEqual(filasCompra(db).map(f => f.estado), ['CERRADA', 'ABIERTA']);
});

test('2t · ⚠️ Bono sin clase con el banco a medias: al volver a pagarlo se cancela ESE cobro y se abre otro, sin esperar diez minutos', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  const estados: Record<string, string> = { pi_ArnesCompra1: 'requires_action' };
  cobrosConEstado(estados);
  retocar((p, j) => {
    if (p.metodo !== 'POST' || p.ruta !== '/v1/payment_intents/pi_ArnesCompra1/cancel') return undefined;
    estados.pi_ArnesCompra1 = 'canceled';
    return { ...j, id: 'pi_ArnesCompra1', status: 'canceled', metadata: {} };
  });
  assert.equal((await comprarBono()).status, 200);
  // Sin decir que lo deja (una app sin actualizar): como antes, y sin tocarlo.
  const sinDecirlo = await comprarBono(61_000);
  assert.deepEqual([sinDecirlo.status, sinDecirlo.json.codigo], [409, 'pago-a-medias'], contexto(sinDecirlo, db));
  assert.equal(peticiones('POST', /\/cancel$/).length, 0);
  const b = await comprarBono(61_000, { abandonaPagoAnterior: true });
  sinRechazos(b, db);
  assert.equal(b.status, 200, contexto(b, db));
  assert.deepEqual(peticiones('POST', /\/cancel$/).map(p => p.ruta), ['/v1/payment_intents/pi_ArnesCompra1/cancel']);
  assert.equal(b.json.clientSecret, 'pi_ArnesCompra2_secret_arnes');
  assert.deepEqual(filasCompra(db).map(f => f.estado), ['CERRADA', 'ABIERTA']);
});

for (const [queda, espera] of [['succeeded', [409, 'pago-en-curso']], ['requires_action', [503, 'error']]] as const) {
  test(`2u · ⚠️ Bono sin clase con el banco a medias que no se deja cancelar y queda «${queda}»: no se abre otro`, { skip: omitir }, async () => {
    const db = baseEstudio({ planes_tarifa: PLANES });
    preparar(db);
    const estados: Record<string, string> = { pi_ArnesCompra1: 'requires_action' };
    cobrosConEstado(estados);
    retocar((p) => {
      if (p.metodo !== 'POST' || p.ruta !== '/v1/payment_intents/pi_ArnesCompra1/cancel') return undefined;
      estados.pi_ArnesCompra1 = queda;
      return { __estado: 400, error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'You cannot cancel this PaymentIntent.' } };
    });
    assert.equal((await comprarBono()).status, 200);
    const b = await comprarBono(61_000, { abandonaPagoAnterior: true });
    assert.deepEqual([b.status, b.json.codigo], espera, contexto(b, db));
    assert.doesNotMatch(String(b.json.error), /no (se )?te (hemos|ha) cobrado/i);
    assert.equal(peticiones('POST', '/v1/payment_intents').length, 1, 'ni un cobro más');
    assert.deepEqual(filasCompra(db).map(f => f.estado), ['ABIERTA']);
  });
}

test('2v · ⚠️ Bono sin clase con el banco a medias: si Stripe falla una vez al cancelar, el siguiente intento lo consigue', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  preparar(db);
  const estados: Record<string, string> = { pi_ArnesCompra1: 'requires_action' };
  cobrosConEstado(estados);
  // Como Stripe: con la misma clave repite el fallo del primer intento (24 h); con otra, atiende de nuevo.
  let claveQueFallo: string | null = null;
  retocar((p, j) => {
    if (p.metodo !== 'POST' || p.ruta !== '/v1/payment_intents/pi_ArnesCompra1/cancel') return undefined;
    claveQueFallo ??= p.idempotencia ?? '(sin clave)';
    const repetida = !!p.idempotencia && p.idempotencia === claveQueFallo;
    if (repetida || peticiones('POST', /\/cancel$/).length === 1) return { __estado: 500, error: { type: 'api_error', message: 'fallo pasajero' } };
    estados.pi_ArnesCompra1 = 'canceled';
    return { ...j, id: 'pi_ArnesCompra1', status: 'canceled', metadata: {} };
  });
  assert.equal((await comprarBono()).status, 200);
  const a = await comprarBono(61_000, { abandonaPagoAnterior: true });
  assert.deepEqual([a.status, a.json.codigo], [503, 'error'], contexto(a, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 1, 'sin certeza, ni un cobro más');
  const b = await comprarBono(62_000, { abandonaPagoAnterior: true });
  assert.equal(b.status, 200, contexto(b, db));
  assert.deepEqual([peticiones('POST', '/v1/payment_intents').length, filasCompra(db).map(f => f.estado)], [2, ['CERRADA', 'ABIERTA']]);
});

// ── La tienda: la tarjeta de un pase suelto (PUNTUAL) y su Bizum son dos cobros. `unSoloCobro` no cubre esa tarifa ──
test('2v2 · ⚠️ P0 · Pase suelto en la tienda, tarjeta rechazada o a medias en su banco y elige Bizum: la tarjeta se cierra ANTES', { skip: omitir }, async () => {
  for (const estado of ['requires_payment_method', 'requires_action']) {
    const db = baseEstudio({ planes_tarifa: [...PLANES, { ...PLANES[2], id: 'plan-puntual', tipo: 'PUNTUAL' }] });
    preparar(db);
    const estados: Record<string, string> = { pi_ArnesCompra1: estado };
    cobrosConEstado(estados);
    retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
    let metadata: Record<string, string> = {};
    retocar((p, j) => {
      if (p.metodo === 'POST' && p.ruta === '/v1/payment_intents') metadata = Object.fromEntries([...p.params].flatMap(([k, v]) => (/^metadata\[(.+)\]$/.test(k) ? [[k.slice(9, -1), v]] : [])));
      if (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesCompra1') return { ...j, metadata };
      if (p.metodo !== 'POST' || p.ruta !== '/v1/payment_intents/pi_ArnesCompra1/cancel') return undefined;
      estados.pi_ArnesCompra1 = 'canceled';
      return { ...j, id: 'pi_ArnesCompra1', status: 'canceled', metadata };
    });
    const tarjeta = await comprarBono(0, { planId: 'plan-puntual' });
    assert.equal(tarjeta.status, 200, contexto(tarjeta, db));
    const { POST } = await import('../../app/api/stripe/checkout/route.ts');
    const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
      method: 'POST', headers: BEARER,
      body: { studioId: STUDIO, planId: 'plan-puntual', socioId: SOCIA, bizum: true, origen: 'app', aceptaCondiciones: true, pagoAnterior: tarjeta.json.clientSecret, abandonaPagoAnterior: true },
    });
    sinRechazos(r, db);
    assert.equal(r.status, 200, contexto(r, db));
    assert.deepEqual([estados.pi_ArnesCompra1, peticiones('POST', '/v1/checkout/sessions').length], ['canceled', 1], 'un solo cobro pagable');
    const orden = peticiones('POST', /./).map(p => p.ruta);
    assert.ok(orden.indexOf('/v1/payment_intents/pi_ArnesCompra1/cancel') < orden.indexOf('/v1/checkout/sessions'));
  }
});

// ── Lista de espera: con UN bono se apunta. Si empezó el A y elige el B, los dos se podían completar (29-dic-2026) ──
const ESPERA = { esperaDeSesionId: 'ses-llena' };
/** El A, pedido como diga `a` y en `estado`; después pide el B (`mas`). `alCancelar`: lo que hace Stripe al cancelar el A. */
async function delBonoAAlB(estado: string, mas: Record<string, unknown>, alCancelar: 'canceled' | 'succeeded' | 'nada' = 'canceled', o: { extra?: Record<string, unknown[]>; haceSeg?: number; a?: Record<string, unknown>[] } = {}) {
  const { extra = {}, haceSeg = 60, a = [ESPERA] } = o;
  const metadata: Record<string, string> = {};
  let creadoEl = 0;
  const db = baseEstudio({ planes_tarifa: PLANES, ...extra });
  preparar(db);
  const estados: Record<string, string> = { pi_ArnesCompra1: estado };
  cobrosConEstado(estados);
  retocar((p, j) => {
    // Lo que Stripe recuerda del A: cuándo se creó y con qué metadata (la de la creación y la que se le añada).
    if (p.metodo === 'POST' && (p.ruta === '/v1/payment_intents' ? !creadoEl++ : p.ruta === '/v1/payment_intents/pi_ArnesCompra1')) {
      for (const [k, v] of p.params) { const m = /^metadata\[(.+)\]$/.exec(k); if (m) metadata[m[1]] = v; }
    }
    if (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesCompra1') return { ...j, metadata: { ...metadata }, created: Math.floor(Date.now() / 1000) - haceSeg };
    if (p.metodo !== 'POST' || p.ruta !== '/v1/payment_intents/pi_ArnesCompra1/cancel') return undefined;
    if (alCancelar !== 'nada') estados.pi_ArnesCompra1 = alCancelar;
    return alCancelar === 'canceled' ? { ...j, id: 'pi_ArnesCompra1', status: 'canceled', metadata: {} }
      : { __estado: 400, error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'You cannot cancel this PaymentIntent.' } };
  });
  estados.pi_ArnesCompra1 = 'requires_payment_method';
  for (const [i, pide] of a.entries()) {
    const r = await comprarBono(i * 1_000, pide);
    assert.deepEqual([r.status, r.json.clientSecret], [200, 'pi_ArnesCompra1_secret_arnes'], contexto(r, db));
  }
  estados.pi_ArnesCompra1 = estado;
  const b = await comprarBono(5_000, { planId: 'plan-suelta', ...ESPERA, abandonaPagoAnterior: true, ...mas });
  sinRechazos(b, db);
  const pagables = Object.values(estados).filter(e => !['canceled', 'succeeded'].includes(e)).length + peticiones('POST', '/v1/payment_intents').length - 1;
  return { db, b, pagables, creados: peticiones('POST', '/v1/payment_intents').length, cancelados: peticiones('POST', /\/cancel$/).map(p => p.ruta) };
}

for (const estado of ['requires_payment_method', 'requires_action']) {
  test(`2w · ⚠️ P0 · Lista de espera: bono A en «${estado}» y elige el B: el A se cierra ANTES; nunca dos pagables`, { skip: omitir }, async () => {
    const { db, b, pagables, cancelados } = await delBonoAAlB(estado, {});
    assert.equal(b.status, 200, contexto(b, db));
    assert.equal(pagables, 1, contexto(b, db));
    assert.deepEqual(cancelados, ['/v1/payment_intents/pi_ArnesCompra1/cancel']);
    const orden = peticiones('POST', /./).map(p => p.ruta);
    assert.ok(orden.indexOf(cancelados[0]) < orden.lastIndexOf('/v1/payment_intents'));
    assert.deepEqual(filasCompra(db).map(f => [f.plan_id, f.estado]), [['plan-bono', 'CERRADA'], ['plan-suelta', 'ABIERTA']]);
  });
}

test('2x · ⚠️ P0 · Lista de espera: el bono A ya está cobrado y sin entregar (o se cobra al cerrarlo): no se abre el B', { skip: omitir }, async () => {
  // También si lo empezó hace horas y lo ha pagado ahora, o si el banco tarda días: sin entregar, otro sería el doble cobro.
  for (const [estado, alCancelar, haceSeg] of [['succeeded', 'canceled', 60], ['processing', 'canceled', 60], ['requires_action', 'succeeded', 60], ['succeeded', 'canceled', 4_000], ['processing', 'canceled', 200_000]] as const) {
    const { db, b, creados } = await delBonoAAlB(estado, {}, alCancelar, { extra: { recibos: [] }, haceSeg });
    assert.deepEqual([b.status, b.json.codigo], [409, 'pago-en-curso'], contexto(b, db));
    assert.doesNotMatch(String(b.json.error), /no (se )?te (hemos|ha) cobrado/i);
    assert.equal(creados, 1, 'ni un cobro más');
  }
});

test('2y · ⚠️ P0 · Lista de espera: Stripe no confirma que el bono A esté cerrado: no se abre el B', { skip: omitir }, async () => {
  const { db, b, creados } = await delBonoAAlB('requires_action', {}, 'nada');
  assert.deepEqual([b.status, b.json.codigo, creados], [503, 'error', 1], contexto(b, db));
  assert.doesNotMatch(String(b.json.error), /no (se )?te (hemos|ha) cobrado/i);
  assert.deepEqual(filasCompra(db).map(f => f.estado), ['ABIERTA']);
});

test('2z · Los bonos conviven: con el A ya entregado se vende el B, y en la tienda empezar otro no toca el primero', { skip: omitir }, async () => {
  const entregado = await delBonoAAlB('succeeded', {}, 'canceled', { extra: { recibos: [{ id: 'rec-web-ArnesCompra1', studio_id: STUDIO }] } });
  assert.deepEqual([entregado.b.status, entregado.creados, entregado.cancelados], [200, 2, []], contexto(entregado.b, entregado.db));
  // Empezado o buscado en la tienda, en cualquiera de los dos lados: son dos compras.
  for (const [a, mas] of [[[ESPERA], { esperaDeSesionId: undefined }], [[{}], {}]] as const) {
    const tienda = await delBonoAAlB('requires_action', mas, 'canceled', { a: [...a] });
    assert.deepEqual([tienda.b.status, tienda.creados, tienda.cancelados], [200, 2, []], contexto(tienda.b, tienda.db));
  }
});

test('2z2 · ⚠️ P0 · Lista de espera: el bono A lo empezó en la tienda y lo eligió para la espera; al pasar al B también se cierra', { skip: omitir }, async () => {
  const { db, b, pagables, cancelados } = await delBonoAAlB('requires_action', {}, 'canceled', { a: [{}, ESPERA] });
  assert.equal(b.status, 200, contexto(b, db));
  assert.deepEqual([pagables, cancelados], [1, ['/v1/payment_intents/pi_ArnesCompra1/cancel']], contexto(b, db));
});

test('2z3 · ⚠️ P0 · Iba a pagar la clase, se llenó y compra un bono para la espera: el cobro de la clase se cierra ANTES', { skip: omitir }, async () => {
  const hace = new Date(Date.now() - 60_000).toISOString();
  const pagoDe = (id: string, socio: string, pi: string) => ({
    id, studio_id: STUDIO, pagador: socio, socio_id: socio, sesion_id: 'ses-llena', plan_id: 'plan-suelta', codigo_descuento_id: null, spot_id: null, importe_centimos: 1500,
    matricula_centimos: 0, cupo_matricula: false, estado: 'ABIERTO', payment_intent_id: pi, referencia_stripe: pi, creado_en: hace, actualizado_en: hace,
  });
  for (const [estado, alCancelar, espera] of [
    ['requires_payment_method', 'canceled', [200, undefined, 1]], ['requires_action', 'canceled', [200, undefined, 1]],
    ['succeeded', 'canceled', [409, 'pago-en-curso', 0]], ['requires_action', 'succeeded', [409, 'pago-en-curso', 0]], ['requires_action', 'nada', [503, 'error', 0]],
  ] as const) {
    const db = baseEstudio({ planes_tarifa: PLANES, pagos_clase: [pagoDe('pc-suyo', SOCIA, 'pi_DeLaClase'), pagoDe('pc-otra', 'soc-otra', 'pi_DeOtra')] }, {}, {
      registrar_resultado_pago_clase: (args, base) => {
        const f = base.tablas.pagos_clase.find(x => x.id === args.p_id && x.estado === 'ABIERTO');
        if (f) f.estado = args.p_estado;
        return { data: null, error: null };
      },
    });
    preparar(db);
    cobrosConEstado({});
    let ahora: string = estado;
    retocar((p, j) => {
      if (!p.ruta.startsWith('/v1/payment_intents/pi_DeLaClase')) return undefined;
      if (p.ruta.endsWith('/cancel')) {
        if (alCancelar !== 'nada') ahora = alCancelar;
        if (alCancelar !== 'canceled') return { __estado: 400, error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'You cannot cancel this PaymentIntent.' } };
      }
      return { ...j, id: 'pi_DeLaClase', status: ahora, metadata: { socioId: SOCIA } };
    });
    const r = await comprarBono(0, { ...ESPERA, abandonaPagoAnterior: true });
    sinRechazos(r, db);
    assert.deepEqual([r.status, r.json.codigo, peticiones('POST', '/v1/payment_intents').length], espera, contexto(r, db));
    if (espera[0] === 200) assert.equal(ahora, 'canceled');
    else assert.doesNotMatch(String(r.json.error), /no (se )?te (hemos|ha) cobrado/i);
    assert.equal(peticiones('POST', /pi_DeOtra/).length, 0, 'el de otra persona no se toca');
    assert.equal(db.tablas.pagos_clase.find(f => f.id === 'pc-otra')?.estado, 'ABIERTO');
  }
});

test('2n · Bono sin clase de una INVITADA (solo email): no usa el ancla, nadie recibe su cobro por saber su email', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  db.tablas.studios[0].compra_publica_modo = 'CREAR_FICHA';
  preparar(db);
  comoAlumna(null);
  cobrosConEstado({});
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioEmail: 'invitada-bono@example.com', socioNombre: 'Invitada' },
  });
  sinRechazos(r, db);
  assert.equal(r.status, 409, contexto(r, db));
  assert.equal(r.json.codigo, 'confirma-correo', 'un bono pide antes confirmar el correo');
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 0);
});

test('2r · Con sesión, sin ficha y sin clase: no se crea ningún cobro', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES });
  db.tablas.socios.length = 0;
  db.tablas.studios[0].compra_publica_modo = 'CREAR_FICHA';
  preparar(db);
  cobrosConEstado({});
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioEmail: USUARIO.email, socioNombre: 'Cliente', mayorDeEdad: true }, headers: BEARER,
  });
  assert.equal(r.status, 403, contexto(r, db));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 0);
});

test('2s · Bono pagado sin cuenta desde la hoja y sin entregar: confirmado el correo, no se paga otra vez', { skip: omitir }, async () => {
  const db = baseEstudio({
    planes_tarifa: PLANES,
    pagos_clase: [{ id: 'pc-invitada', studio_id: STUDIO, pagador: quienPaga(null, USUARIO.email), socio_id: null, sesion_id: 'ses-otra', plan_id: 'plan-bono', estado: 'ABIERTO', payment_intent_id: 'pi_ArnesCompra9' }],
  });
  db.tablas.socios.length = 0;
  db.tablas.studios[0].compra_publica_modo = 'CREAR_FICHA';
  preparar(db);
  cobrosConEstado({ pi_ArnesCompra9: 'succeeded' });
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', { method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono' }, headers: BEARER });
  assert.equal(r.status, 409, contexto(r, db));
  assert.equal(r.json.codigo, 'ya-pagado');
  assert.equal(peticiones('POST', '/v1/checkout/sessions').length, 0);
});

test('2m · Bono sin clase: otro código de descuento cancela el cobro anterior antes de abrir otro', { skip: omitir }, async () => {
  const db = baseEstudio({
    planes_tarifa: PLANES,
    codigos_descuento: [{ id: 'cod-diez', studio_id: STUDIO, codigo: 'DIEZ', tipo: 'PORCENTAJE', valor: 10, activo: true, usos: 0, max_usos: null, desde: null, hasta: null, solo_nuevas: false, planes: null }],
  });
  preparar(db);
  cobrosConEstado({});
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/payment_intents/pi_ArnesCompra1/cancel' ? { ...j, id: 'pi_ArnesCompra1', status: 'canceled', metadata: {} } : undefined));
  assert.equal((await comprarBono()).status, 200);
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const b = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, codigoDescuento: 'DIEZ' }, headers: BEARER,
  });
  sinRechazos(b, db);
  // Si el código del fixture no se aplica (forma del modelo), el contenido es el mismo y se reutiliza: la prueba lo dice.
  if (b.json.codigoAplicado !== true) assert.fail(`el código de fixture no se aplicó: ${JSON.stringify(b.json)}`);
  assert.equal(b.status, 200, contexto(b, db));
  unaPeticion('POST', '/v1/payment_intents/pi_ArnesCompra1/cancel', b, db);
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 2);
});

async function comprarBonoEnLaWebSinFicha(headers: Record<string, string>, socioEmail?: string, estado = 200) {
  const db = baseEstudio({ planes_tarifa: PLANES });
  db.tablas.socios.length = 0;
  db.tablas.studios[0].compra_publica_modo = 'CREAR_FICHA';
  preparar(db);
  if (!headers.authorization) comoAlumna(null);
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioNombre: 'Cliente', mayorDeEdad: true, ...(socioEmail ? { socioEmail } : {}) }, headers,
  });
  sinRechazos(r, db);
  assert.equal(r.status, estado, contexto(r, db));
  if (estado !== 200) {
    assert.equal(r.json.codigo, 'confirma-correo');
    assert.equal(peticiones('POST', '/v1/checkout/sessions').length, 0);
    return null as never;
  }
  return unaPeticion('POST', '/v1/checkout/sessions', r, db);
}

test('2o · Bono en la web con sesión y sin ficha: va a su correo, con clave y mirando sus otros cobros', { skip: omitir }, async () => {
  const p = await comprarBonoEnLaWebSinFicha(BEARER);
  assert.equal(parametrosDe(p).customer_email, USUARIO.email.toLowerCase());
  assert.ok(p.idempotencia, 'dos pestañas mandan la misma clave');
  assert.ok(peticiones('GET', '/v1/checkout/sessions').length >= 2, 'la guarda lista antes y después de crear');
});

test('2p · Bono en la web sin sesión, o con otro correo escrito: primero se confirma, sin cobro', { skip: omitir }, async () => {
  await comprarBonoEnLaWebSinFicha({}, 'otra@example.com', 409);
  await comprarBonoEnLaWebSinFicha(BEARER, 'otra@example.com', 409);
  assert.equal(peticiones('GET', '/v1/checkout/sessions').length, 0);
});

// Sin correo en la sesión de Stripe lo escribe quien paga, y la búsqueda por correo no lo vuelve a encontrar.
async function bonoConFicha(o: { socioEmail?: string; emailFicha?: string; enlace?: boolean }) {
  const token = 'A'.repeat(43);
  const db = baseEstudio(
    {
      planes_tarifa: PLANES,
      ...(o.enlace ? {
        sesiones: [{ id: 'ses-wa', studio_id: STUDIO, inicio: new Date(Date.now() + 86_400_000).toISOString(), cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
        plan_tipos_clase: [],
        whatsapp_identidades: [{ studio_id: STUDIO, socio_id: SOCIA, origen: 'vinculacion', contacto_ref: 'c-1' }],
        whatsapp_enlaces_pago: [{ id: 'wa-1', studio_id: STUDIO, socio_id: SOCIA, sesion_id: 'ses-wa', plan_id: 'plan-bono', importe_centimos: 9000, expira_en: new Date(Date.now() + 3_600_000).toISOString(), contacto_ref: 'c-1', token_hash: hashToken(token) }],
      } : {}),
    },
    o.emailFicha === undefined ? {} : { email: o.emailFicha },
    o.enlace ? { aforo_efectivo: () => ({ data: 10, error: null }), evaluar_reserva: evaluarSinPlanConSitio } : {},
  );
  preparar(db);
  if (o.enlace) comoAlumna(null);
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST',
    body: o.enlace ? { whatsappPagoToken: token } : { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, ...(o.socioEmail ? { socioEmail: o.socioEmail } : {}) },
    headers: o.enlace ? {} : BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  return parametrosDe(unaPeticion('POST', '/v1/checkout/sessions', r, db));
}

test('2w · Bono con ficha y sin correo en la petición: la sesión nace con el de su cuenta', { skip: omitir }, async () => {
  assert.equal((await bonoConFicha({ emailFicha: 'otra-ficha@example.com' })).customer_email, USUARIO.email.toLowerCase());
});

test('2x · Bono con ficha y correo en la petición: se respeta ese', { skip: omitir }, async () => {
  assert.equal((await bonoConFicha({ socioEmail: 'Elegido@Example.com' })).customer_email, 'elegido@example.com');
});

test('2y · Bono por enlace de WhatsApp: el correo de la ficha, en minúsculas', { skip: omitir }, async () => {
  assert.equal((await bonoConFicha({ enlace: true, emailFicha: 'Ana.Ficha@Example.com' })).customer_email, 'ana.ficha@example.com');
});

test('2z · Bono por enlace de WhatsApp con el correo de la ficha mal escrito: se cobra sin correo, como antes', { skip: omitir }, async () => {
  assert.equal((await bonoConFicha({ enlace: true, emailFicha: 'ana@example.com.' })).customer_email, undefined);
});

// I-087: corregir el correo de la ficha entre dos intentos del mismo enlace no puede dejar la clase sin poder pagarse
// (la misma clave con otro correo es `idempotency_error`), ni dejar dos sesiones pagables.
async function enlaceDeClase() {
  const token = 'B'.repeat(43);
  const db = baseEstudio(
    {
      // PUNTUAL: con un bono, la guarda de «un solo cobro» ya cerraría la otra y no probaría nada del enlace.
      planes_tarifa: PLANES.map(x => (x.id === 'plan-suelta' ? { ...x, tipo: 'PUNTUAL' } : x)),
      sesiones: [{ id: 'ses-wa', studio_id: STUDIO, inicio: new Date(Date.now() + 86_400_000).toISOString(), cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
      plan_tipos_clase: [],
      whatsapp_identidades: [{ studio_id: STUDIO, socio_id: SOCIA, origen: 'vinculacion', contacto_ref: 'c-1' }],
      whatsapp_enlaces_pago: [{ id: 'wa-1', studio_id: STUDIO, socio_id: SOCIA, sesion_id: 'ses-wa', plan_id: 'plan-suelta', importe_centimos: 1500, expira_en: new Date(Date.now() + 3_600_000).toISOString(), contacto_ref: 'c-1', token_hash: hashToken(token) }],
    },
    { email: 'mal@example.com' },
    { aforo_efectivo: () => ({ data: 10, error: null }), evaluar_reserva: evaluarSinPlanConSitio },
  );
  preparar(db);
  comoAlumna(null);
  // Un Stripe que recuerda: la misma clave con otro correo se rechaza.
  const porClave = new Map<string, { id: string; correo: string | null }>();
  const sesiones = new Map<string, { status: string; customer_email: string | null; metadata: Record<string, string> }>();
  const meta = (p: { params: URLSearchParams }) => Object.fromEntries([...p.params].flatMap(([k, v]) => (/^metadata\[(.+)\]$/.test(k) ? [[k.slice(9, -1), v]] : [])));
  const fallo = { expirar: false };
  retocar((p, j) => {
    const id = p.ruta.split('/')[4];
    if (p.ruta === '/v1/checkout/sessions' && p.metodo === 'GET') {
      const status = p.params.get('status');
      return { ...j, has_more: false, data: [...sesiones].filter(([, s]) => s.status === status).map(([i, s]) => ({ id: i, object: 'checkout.session', ...s })) };
    }
    if (p.ruta === '/v1/checkout/sessions' && p.metodo === 'POST') {
      const correo = p.params.get('customer_email');
      const antes = porClave.get(p.idempotencia!);
      if (antes && antes.correo !== correo) return { __estado: 400, error: { type: 'idempotency_error', message: 'misma clave, otros parámetros' } };
      const sesion = antes?.id ?? `cs_test_ArnesW${porClave.size + 1}`;
      if (!antes) { porClave.set(p.idempotencia!, { id: sesion, correo }); sesiones.set(sesion, { status: 'open', customer_email: correo, metadata: meta(p) }); }
      return { ...j, id: sesion, status: 'open', url: `https://checkout.stripe.com/${sesion}`, ...(antes ? { __repetida: true } : {}) };
    }
    if (!id || !sesiones.has(id)) return undefined;
    const s = sesiones.get(id)!;
    if (p.metodo === 'POST' && p.ruta.endsWith('/expire')) {
      if (fallo.expirar) return { __estado: 400, error: { type: 'invalid_request_error', message: 'no se puede cerrar ahora' } };
      s.status = 'expired';
    } else if (p.metodo === 'POST') Object.assign(s.metadata, meta(p));
    return { ...j, id, url: `https://checkout.stripe.com/${id}`, metadata: s.metadata, status: s.status, payment_status: s.status === 'complete' ? 'paid' : 'unpaid' };
  });
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  return {
    db, sesiones, fallo,
    pedir: () => llamar(POST as Manejador, '/api/stripe/checkout', { method: 'POST', body: { whatsappPagoToken: token }, headers: {} }),
    ficha: (email: string) => { db.tablas.socios[0].email = email; },
    abiertas: () => [...sesiones.values()].filter(s => s.status === 'open').map(s => s.customer_email),
  };
}

test('2ak · enlace de clase: al corregir el correo se puede pagar y queda una sola sesión, también al volver al anterior', { skip: omitir }, async () => {
  const e = await enlaceDeClase();
  const a = await e.pedir();
  assert.equal(a.status, 200, contexto(a, e.db));
  e.ficha('bien@example.com');
  const b = await e.pedir();
  assert.equal(b.status, 200, contexto(b, e.db));
  assert.deepEqual(e.abiertas(), ['bien@example.com']);
  const otra = await e.pedir();
  assert.equal(otra.json.url, b.json.url, 'dos pestañas, la misma sesión');
  e.ficha('mal@example.com');
  const c = await e.pedir();
  assert.equal(c.status, 200, contexto(c, e.db));
  assert.deepEqual(e.abiertas(), ['mal@example.com']);
});

test('2al · enlace de clase: si la de antes ya se pagó o no se puede cerrar, no se abre otra pagable', { skip: omitir }, async () => {
  const e = await enlaceDeClase();
  await e.pedir();
  e.ficha('bien@example.com');
  e.fallo.expirar = true;
  const r = await e.pedir();
  assert.equal(r.status, 503, contexto(r, e.db));
  e.fallo.expirar = false;
  e.sesiones.get('cs_test_ArnesW1')!.status = 'complete';
  const pagado = await e.pedir();
  assert.equal(pagado.status, 409, contexto(pagado, e.db));
  assert.equal(pagado.json.codigo, 'ya-pagado');
  assert.ok(!e.abiertas().includes('mal@example.com'));
  assert.deepEqual(e.abiertas(), []);
});

test('2am · enlace de clase: una petición con el correo de antes, que no vio la nueva, no deja dos pagables', { skip: omitir }, async () => {
  const e = await enlaceDeClase();
  await e.pedir();
  e.ficha('bien@example.com');
  await e.pedir();
  // La que llega tarde: leyó la ficha de antes y, hasta que pide su sesión, no ve la del correo nuevo.
  e.ficha('mal@example.com');
  let haPedido = false;
  retocar((p, j) => {
    if (p.ruta !== '/v1/checkout/sessions') return undefined;
    if (p.metodo === 'POST') { haPedido = true; return undefined; }
    return haPedido ? undefined : { ...j, data: (j.data as { customer_email: string }[]).filter(x => x.customer_email === 'mal@example.com') };
  });
  const tarde = await e.pedir();
  assert.equal(tarde.status, 200, contexto(tarde, e.db));
  assert.deepEqual(e.abiertas(), ['mal@example.com']);
});

test('2q · Bono en la web con un código que no entra: se dice y no se abre ningún cobro', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES, codigos_descuento: [] });
  preparar(db);
  const { POST } = await import('../../app/api/stripe/checkout/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/checkout', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, socioEmail: USUARIO.email, codigoDescuento: 'NOEXISTE' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 409, contexto(r, db));
  assert.equal(r.json.codigo, 'codigo-no-valido');
  assert.equal(peticiones('POST', '/v1/checkout/sessions').length, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3 y 4. Guardar, cambiar y quitar la tarjeta
// ─────────────────────────────────────────────────────────────────────────────

test('3a · Guardar tarjeta: abre el Checkout incrustado en modo setup (crea el Customer si no hay)', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_customer_id: null });
  preparar(db);
  const { POST } = await import('../../app/api/public/tarjeta/route.ts');
  const r = await llamar(POST as Manejador, '/api/public/tarjeta', { method: 'POST', body: { studioId: STUDIO }, headers: BEARER });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.ok(r.json.clientSecret, contexto(r, db));
  unaPeticion('POST', '/v1/customers', r, db);
  const params = parametrosDe(unaPeticion('POST', '/v1/checkout/sessions', r, db));
  assert.equal(params.mode, 'setup');
  assert.equal(params.ui_mode, 'embedded_page');
  assert.equal(params.redirect_on_completion, 'if_required');
  assert.deepEqual(params.consent_collection, { payment_method_reuse_agreement: { position: 'auto' } });
  assert.ok(Number(params.expires_at) >= Math.floor(Date.now() / 1000) + 30 * 60, 'Stripe exige ≥ 30 min');
});

function sesionDeTarjetaCompletada(pmNueva: string) {
  retocar((p, j) => (p.metodo === 'GET' && p.ruta.startsWith('/v1/checkout/sessions/') ? {
    ...j, mode: 'setup', status: 'complete', customer: CUSTOMER, created: Math.floor(Date.now() / 1000) - 60,
    metadata: { studioId: STUDIO, socioId: SOCIA, purpose: 'tarjeta', origen: 'app' },
    setup_intent: { ...(j.setup_intent as object), status: 'succeeded', payment_method: pmNueva },
  } : undefined));
  retocar((p, j) => (p.metodo === 'GET' && p.ruta.startsWith('/v1/payment_methods/') ? { ...j, customer: CUSTOMER, type: 'card' } : undefined));
}

test('3b · Cambiar tarjeta: la confirmación (GET ?sesion=) la escribe y suelta la anterior', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_payment_method_id: 'pm_ArnesVieja' });
  preparar(db);
  sesionDeTarjetaCompletada('pm_ArnesNueva');
  const { GET } = await import('../../app/api/public/tarjeta/route.ts');
  const r = await llamar(GET as Manejador, `/api/public/tarjeta?studioId=${STUDIO}&sesion=cs_test_ArnesTarjeta`, { headers: BEARER });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.equal(r.json.confirmacion, 'guardada', contexto(r, db));
  const leer = unaPeticion('GET', '/v1/checkout/sessions/cs_test_ArnesTarjeta', r, db);
  assert.match(leer.query, /expand/);
  assert.equal(db.tablas.socios[0].stripe_payment_method_id, 'pm_ArnesNueva');
  unaPeticion('POST', '/v1/payment_methods/pm_ArnesVieja/detach', r, db);
});

test('3c · Guardar tarjeta: el webhook checkout.session.completed (mode setup) la escribe', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_payment_method_id: null });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta.startsWith('/v1/setup_intents/')
    ? { ...j, status: 'succeeded', payment_method: { ...(j.payment_method as object), id: 'pm_ArnesWebhook', customer: CUSTOMER, type: 'card' } } : undefined));
  const sesion = await objetoDeStripeMock('/v1/checkout/sessions/cs_test_ArnesSetup');
  const r = await entregarEvento('checkout.session.completed', {
    ...sesion, mode: 'setup', status: 'complete', customer: CUSTOMER, setup_intent: 'seti_ArnesSetup', payment_intent: null,
    metadata: { studioId: STUDIO, socioId: SOCIA, purpose: 'tarjeta', origen: 'app' },
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const si = unaPeticion('GET', '/v1/setup_intents/seti_ArnesSetup', r, db);
  assert.equal(si.cuenta, CUENTA);
  assert.equal(db.tablas.socios[0].stripe_payment_method_id, 'pm_ArnesWebhook', contexto(r, db));
});

test('4a · Quitar la tarjeta de los cobros: se limpia la ficha y se suelta en Stripe', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_payment_method_id: 'pm_ArnesCobros', metodo_pago_preferido: 'TARJETA' });
  preparar(db);
  const { DELETE } = await import('../../app/api/public/tarjeta/route.ts');
  const r = await llamar(DELETE as Manejador, '/api/public/tarjeta', { method: 'DELETE', body: { studioId: STUDIO }, headers: BEARER });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.equal(unaPeticion('POST', '/v1/payment_methods/pm_ArnesCobros/detach', r, db).cuenta, CUENTA);
  assert.equal(db.tablas.socios[0].stripe_payment_method_id, null);
});

test('4b · Quitar una tarjeta guardada para pagar en la app', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_payment_method_id: 'pm_ArnesCobros' });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_methods/pm_ArnesGuardada'
    ? { ...j, customer: CUSTOMER, type: 'card', allow_redisplay: 'always' } : undefined));
  const { DELETE } = await import('../../app/api/public/tarjeta/route.ts');
  const r = await llamar(DELETE as Manejador, '/api/public/tarjeta', {
    method: 'DELETE', body: { studioId: STUDIO, paymentMethodId: 'pm_ArnesGuardada' }, headers: BEARER,
  });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  unaPeticion('POST', '/v1/payment_methods/pm_ArnesGuardada/detach', r, db);
});

test('4c · Listar sus tarjetas (GET)', { skip: omitir }, async () => {
  const db = baseEstudio({}, { stripe_payment_method_id: 'pm_ArnesCobros' });
  preparar(db);
  const { GET } = await import('../../app/api/public/tarjeta/route.ts');
  const r = await llamar(GET as Manejador, `/api/public/tarjeta?studioId=${STUDIO}`, { headers: BEARER });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  unaPeticion('GET', '/v1/payment_methods', r, db);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Cobro automático off-session
// ─────────────────────────────────────────────────────────────────────────────

for (const caso of [
  { nombre: '5a · Cobro automático con la tarjeta guardada', socia: { stripe_payment_method_id: 'pm_ArnesCobros' }, pm: 'pm_ArnesCobros', estadoPi: 'succeeded' },
  { nombre: '5b · Cobro automático por SEPA (adeudo en processing)', socia: { sepa_payment_method_id: 'pm_ArnesSepa', sepa_mandate_id: 'mandate_Arnes', metodo_pago_preferido: 'SEPA' }, pm: 'pm_ArnesSepa', estadoPi: 'processing' },
]) {
  test(caso.nombre, { skip: omitir }, async () => {
    const db = baseEstudio({
      recibos: [{ id: 'rec-arnes-off', studio_id: STUDIO, socio_id: SOCIA, importe: 60, concepto: 'Mensual', estado: 'PENDIENTE', intentos_reintento: 1, suscripcion_id: null, es_renovacion: false, proximo_reintento: new Date(Date.now() - 60_000).toISOString() }],
    }, caso.socia);
    preparar(db);
    retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/payment_intents' ? { ...j, status: caso.estadoPi } : undefined));
    const { cobrarReciboOffSession } = await import('./stripe-cobros.ts');
    const r = await cobrarReciboOffSession({ reciboId: 'rec-arnes-off', socioId: SOCIA, studioId: STUDIO, via: 'AUTOMATICO' });
    sinRechazos(r, db);
    const p = unaPeticion('POST', '/v1/payment_intents', r, db);
    assert.equal(p.cuenta, CUENTA);
    assert.equal(p.idempotencia, `offsession-cobro-rec-arnes-off-i1-${caso.pm}-6000`);
    const params = parametrosDe(p);
    assert.equal(params.off_session, 'true');
    assert.equal(params.confirm, 'true');
    assert.equal(params.payment_method, caso.pm);
    assert.ok(r.ok, contexto(r, db));
  });
}

test('5c · Cobro a mano (STAFF) con un pago online abierto: lo cierra en Stripe antes de cobrar', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-staff', studio_id: STUDIO, socio_id: SOCIA, importe: 60, concepto: 'Mensual', estado: 'PENDIENTE', intentos_reintento: 0, suscripcion_id: null, es_renovacion: false, checkout_session_id: 'cs_test_ArnesAbierta' }],
  }, { stripe_payment_method_id: 'pm_ArnesCobros' });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesAbierta' ? { ...j, status: 'open', payment_status: 'unpaid' } : undefined));
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/checkout/sessions/cs_test_ArnesAbierta/expire' ? { ...j, status: 'expired', payment_status: 'unpaid' } : undefined));
  retocar((p, j) => (p.metodo === 'POST' && p.ruta === '/v1/payment_intents' ? { ...j, status: 'succeeded' } : undefined));
  const { cobrarReciboOffSession } = await import('./stripe-cobros.ts');
  const r = await cobrarReciboOffSession({ reciboId: 'rec-arnes-staff', socioId: SOCIA, studioId: STUDIO });
  sinRechazos(r, db);
  unaPeticion('POST', '/v1/checkout/sessions/cs_test_ArnesAbierta/expire', r, db);
  assert.equal(unaPeticion('POST', '/v1/payment_intents', r, db).idempotencia, 'offsession-cobro-rec-arnes-staff-i0-pm_ArnesCobros-6000');
  assert.ok(r.ok, contexto(r, db));
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Devolución y reversión
// ─────────────────────────────────────────────────────────────────────────────

test('6a · Devolver un recibo cobrado (el estudio lo pide; sin el PI guardado, lo busca)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-web-arnes', studio_id: STUDIO, socio_id: SOCIA, importe: 15, concepto: 'Clase suelta', estado: 'COBRADO', fecha_cobro: new Date().toISOString(), suscripcion_id: null, stripe_payment_intent_id: null }],
  });
  preparar(db);
  comoEstudio({ userId: 'u-duena', studioId: STUDIO, rol: 'PROPIETARIO' });
  retocar((p, j) => (p.ruta === '/v1/payment_intents/search'
    ? { ...j, data: [{ ...((j.data as object[])[0] ?? {}), id: 'pi_ArnesCobrado', status: 'succeeded' }] } : undefined));
  const { POST } = await import('../../app/api/reembolsos/route.ts');
  const r = await llamar(POST as Manejador, '/api/reembolsos', { method: 'POST', body: { reciboId: 'rec-web-arnes' } });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  unaPeticion('GET', '/v1/payment_intents/search', r, db);
  const ref = unaPeticion('POST', '/v1/refunds', r, db);
  assert.equal(ref.cuenta, CUENTA);
  assert.equal(ref.idempotencia, 'reembolso-v2-rec-web-arnes');
  assert.equal(parametrosDe(ref).payment_intent, 'pi_ArnesCobrado');
});

test('6b · Devolver un cobro con comisión de plataforma (refund_application_fee)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-fee', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'COBRADO', fecha_cobro: new Date().toISOString(), suscripcion_id: null, stripe_payment_intent_id: 'pi_ArnesFee' }],
  });
  preparar(db);
  comoEstudio({ userId: 'u-duena', studioId: STUDIO, rol: 'PROPIETARIO' });
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesFee' ? { ...j, application_fee_amount: 90 } : undefined));
  const { POST } = await import('../../app/api/reembolsos/route.ts');
  const r = await llamar(POST as Manejador, '/api/reembolsos', { method: 'POST', body: { reciboId: 'rec-arnes-fee' } });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const params = parametrosDe(unaPeticion('POST', '/v1/refunds', r, db));
  assert.equal(params.refund_application_fee, 'true');
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Webhooks (firmados como Connect, con objetos con la forma de stripe-mock)
// ─────────────────────────────────────────────────────────────────────────────

/** Un objeto tal como lo devuelve stripe-mock, para construir el evento con su forma. */
async function objetoDeStripeMock(ruta: string): Promise<Record<string, unknown>> {
  const r = await fetch(`http://localhost:${process.env.STRIPE_MOCK_PORT ?? 12191}${ruta}`, { headers: { Authorization: 'Bearer sk_test_123' } });
  return (await r.json()) as Record<string, unknown>;
}

let eventos = 0;
async function entregarEvento(tipo: string, objeto: Record<string, unknown>, idEstable?: string) {
  const Stripe = (await import('stripe')).default;
  const payload = JSON.stringify({
    id: idEstable ?? `evt_arnes_${++eventos}_${Date.now()}`, object: 'event', type: tipo, account: CUENTA, api_version: '2026-06-24.dahlia',
    created: Math.floor(Date.now() / 1000), livemode: false, pending_webhooks: 1, request: { id: null, idempotency_key: null },
    data: { object: objeto },
  });
  const firma = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRETO_WEBHOOK_CONNECT });
  const { POST } = await import('../../app/api/stripe/webhook/route.ts');
  const r = await llamar(POST as Manejador, '/api/stripe/webhook', { method: 'POST', texto: payload, headers: { 'stripe-signature': firma } });
  await esperarDespues();
  return r;
}

test('7a · Webhook checkout.session.completed (mode payment) de un recibo', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-wh', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'PENDIENTE', suscripcion_id: null, checkout_session_id: 'cs_test_ArnesPago' }],
  });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta.startsWith('/v1/payment_intents/')
    ? {
      ...j, status: 'succeeded', amount: 4500, amount_received: 4500, setup_future_usage: 'off_session', payment_method_types: ['card'],
      payment_method: typeof j.payment_method === 'object' && j.payment_method ? { ...j.payment_method, id: 'pm_ArnesPagada', type: 'card' } : 'pm_ArnesPagada',
      metadata: { reciboId: 'rec-arnes-wh', origen: 'tarjeta_recibo', studioId: STUDIO },
    } : undefined));
  const sesion = await objetoDeStripeMock('/v1/checkout/sessions/cs_test_ArnesPago');
  const evento = {
    ...sesion, mode: 'payment', status: 'complete', payment_status: 'paid', amount_total: 4500, customer: CUSTOMER,
    payment_intent: 'pi_ArnesPago', setup_intent: null,
    metadata: { studioId: STUDIO, reciboId: 'rec-arnes-wh', socioId: SOCIA, pagadorVerificado: '1' },
  };
  const eventId = 'evt_arnes_cobro_reintento';
  // Simula fallo de BD después del 200 a Stripe. La fila queda `fallido` y el
  // cron/reenvío puede reclamarla; el segundo intento completa el cobro.
  db.fallarSiguienteEscritura('recibos', 'update');
  const primerIntento = await entregarEvento('checkout.session.completed', evento, eventId);
  assert.equal(primerIntento.status, 200, contexto(primerIntento, db));
  assert.equal(db.tablas.recibos[0].estado, 'PENDIENTE');
  assert.equal(db.tablas.webhook_events.find(f => f.id === `connect:${eventId}`)?.estado, 'fallido');

  const r = await entregarEvento('checkout.session.completed', evento, eventId);
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  assert.equal(db.tablas.recibos[0].estado, 'COBRADO', contexto(r, db));
  // Pagó ella misma con su sesión: se guarda la tarjeta con la que pagó.
  assert.match(unaPeticion('GET', '/v1/payment_intents/pi_ArnesPago', r, db).query, /expand/);
  assert.equal(db.tablas.socios[0].stripe_payment_method_id, 'pm_ArnesPagada', contexto(r, db));
  const escriturasFinales = db.escrituras.length;
  const reciboFinal = { ...db.tablas.recibos[0] };
  const duplicado = await entregarEvento('checkout.session.completed', evento, eventId);
  assert.equal(duplicado.json.duplicate, true, contexto(duplicado, db));
  assert.equal(db.escrituras.length, escriturasFinales, 'una reentrega completada no repite efectos económicos');
  assert.deepEqual(db.tablas.recibos[0], reciboFinal);
});

// Estos dos eventos no le piden nada a Stripe (todo sale del propio evento): lo que se
// comprueba es que el manejador real los procese con la forma de stripe-mock.
// (`payment_failed` solo lo atiende para un adeudo SEPA: el rechazo de una tarjeta lo
// resuelve en el acto `cobrarReciboOffSession`.)
for (const caso of [
  { tipo: 'payment_intent.succeeded', estadoPi: 'succeeded', cobrado: 6000, origen: 'tarjeta_recibo', recibo: 'PENDIENTE' },
  { tipo: 'payment_intent.payment_failed', estadoPi: 'requires_payment_method', cobrado: 0, origen: 'sepa_recibo', recibo: 'EN_CURSO' },
]) {
  test(`7b · Webhook ${caso.tipo} de un cobro off-session (${caso.origen}; sin llamadas a Stripe: se mira el efecto)`, { skip: omitir }, async () => {
    const db = baseEstudio({
      recibos: [{ id: 'rec-arnes-pi', studio_id: STUDIO, socio_id: SOCIA, importe: 60, concepto: 'Mensual', estado: caso.recibo, suscripcion_id: null, intentos_reintento: 0, stripe_payment_intent_id: 'pi_ArnesOff', fecha_vencimiento: new Date().toISOString().slice(0, 10) }],
    });
    preparar(db);
    const pi = await objetoDeStripeMock('/v1/payment_intents/pi_ArnesOff');
    const r = await entregarEvento(caso.tipo, {
      ...pi, status: caso.estadoPi, amount: 6000, amount_received: caso.cobrado,
      customer: CUSTOMER, payment_method: 'pm_ArnesCobros', metadata: { reciboId: 'rec-arnes-pi', socioId: SOCIA, origen: caso.origen },
      last_payment_error: caso.cobrado ? null : { code: 'card_declined', decline_code: 'insufficient_funds', message: 'Your card has insufficient funds.', type: 'card_error' },
    });
    sinRechazos(r, db);
    assert.equal(r.status, 200, contexto(r, db));
    const recibo = db.tablas.recibos[0];
    if (caso.cobrado) {
      assert.equal(recibo.estado, 'COBRADO', contexto(r, db));
    } else {
      // Dunning: cuenta el intento y programa el siguiente.
      assert.equal(recibo.intentos_reintento, 1, contexto(r, db));
      assert.ok(recibo.proximo_reintento, contexto(r, db));
    }
    assert.equal(peticiones('GET', /./).length + peticiones('POST', /./).length, 0, 'no le pide nada a Stripe');
  });
}

test('7c · Webhook charge.refunded (total) de una clase pagada: lista los reembolsos del cargo', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-web-arnes-cl', studio_id: STUDIO, socio_id: SOCIA, importe: 15, concepto: 'Clase suelta', estado: 'COBRADO', suscripcion_id: 'sus-web-arnes-cl' }],
    pagos_clase: [{ id: 'pc-arnes', studio_id: STUDIO, estado: 'COMPENSADA', payment_intent_id: 'pi_ArnesClase', suscripcion_id: 'sus-web-arnes-cl', importe_centimos: 1500, matricula_centimos: 0 }],
  });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesClase'
    ? { ...j, metadata: { reciboId: 'rec-web-arnes-cl', origen: 'plan_web_embebido', studioId: STUDIO } } : undefined));
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/refunds'
    ? { ...j, data: [{ ...((j.data as object[])[0] ?? {}), status: 'succeeded' }], has_more: false } : undefined));
  const cargo = await objetoDeStripeMock('/v1/charges/ch_ArnesClase');
  const evento = { ...cargo, id: 'ch_ArnesClase', payment_intent: 'pi_ArnesClase', amount: 1500, amount_refunded: 1500, refunded: true };
  const r = await entregarEvento('charge.refunded', evento, 'evt_arnes_reembolso');
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const lista = unaPeticion('GET', '/v1/refunds', r, db);
  assert.match(lista.query, /charge=ch_ArnesClase/);
  assert.equal(lista.cuenta, CUENTA);
  const devolucionesAntes = db.tablas.devoluciones?.length ?? 0;
  const retry = await entregarEvento('charge.refunded', evento, 'evt_arnes_reembolso');
  assert.equal(retry.json.duplicate, true, contexto(retry, db));
  assert.equal(db.tablas.devoluciones?.length ?? 0, devolucionesAntes, 'un reintento de reembolso no duplica su anotación');
});

test('7d · Webhook charge.refund.updated (el reembolso pendiente sale)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-web-arnes-cl', studio_id: STUDIO, socio_id: SOCIA, importe: 15, concepto: 'Clase suelta', estado: 'DEVUELTO', suscripcion_id: 'sus-web-arnes-cl' }],
    pagos_clase: [{ id: 'pc-arnes', studio_id: STUDIO, estado: 'COMPENSADA', payment_intent_id: 'pi_ArnesClase', suscripcion_id: 'sus-web-arnes-cl', importe_centimos: 1500, matricula_centimos: 0 }],
  }, {}, { revertir_compra_de_clase: () => ({ data: [{ cambiado: true, estado_pago: 'REEMBOLSADA', reserva_cancelada: true, bono_revertido: true, motivo_sin_revertir: null, sesion_clase_id: null, suscripcion_entregada_id: null, promovida_id: null, oferta_id: null, oferta_hasta: null }], error: null }) });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesClase'
    ? { ...j, metadata: { reciboId: 'rec-web-arnes-cl', origen: 'plan_web_embebido', studioId: STUDIO } } : undefined));
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/charges/ch_ArnesClase' ? { ...j, amount: 1500, amount_refunded: 1500, refunded: true } : undefined));
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/refunds'
    ? { ...j, data: [{ ...((j.data as object[])[0] ?? {}), status: 'succeeded' }], has_more: false } : undefined));
  const refund = await objetoDeStripeMock('/v1/refunds/re_ArnesClase');
  const r = await entregarEvento('charge.refund.updated', { ...refund, status: 'succeeded', charge: 'ch_ArnesClase', payment_intent: 'pi_ArnesClase', amount: 1500 });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  unaPeticion('GET', '/v1/charges/ch_ArnesClase', r, db);
  unaPeticion('GET', '/v1/refunds', r, db);
  assert.ok(db.rpcsLlamadas.some(c => c.nombre === 'revertir_compra_de_clase'), contexto(r, db));
});

test('7e · Webhook charge.dispute.closed (perdida)', { skip: omitir }, async () => {
  const db = baseEstudio({
    recibos: [{ id: 'rec-arnes-disp', studio_id: STUDIO, socio_id: SOCIA, importe: 45, concepto: 'Cuota', estado: 'COBRADO', suscripcion_id: null, disputa_estado: 'needs_response' }],
  });
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_intents/pi_ArnesDisp'
    ? { ...j, metadata: { reciboId: 'rec-arnes-disp', origen: 'tarjeta_recibo', studioId: STUDIO } } : undefined));
  const disputa = await objetoDeStripeMock('/v1/disputes/dp_ArnesDisp');
  const r = await entregarEvento('charge.dispute.closed', { ...disputa, status: 'lost', amount: 4500, charge: 'ch_ArnesDisp', payment_intent: 'pi_ArnesDisp' });
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  unaPeticion('GET', '/v1/payment_intents/pi_ArnesDisp', r, db);
});

test('7f · De la Tienda al webhook: payment_intent.succeeded con la metadata REAL del cobro entrega y guarda la tarjeta', { skip: omitir }, async () => {
  const db = baseEstudio({ planes_tarifa: PLANES }, { stripe_payment_method_id: null });
  preparar(db);
  const { POST } = await import('../../app/api/public/checkout-embebido/route.ts');
  const compra = await llamar(POST as Manejador, '/api/public/checkout-embebido', {
    method: 'POST', body: { studioId: STUDIO, planId: 'plan-mensual', socioId: SOCIA }, headers: BEARER,
  });
  assert.equal(compra.status, 200, contexto(compra, db));
  const creado = parametrosDe(unaPeticion('POST', '/v1/payment_intents', compra, db));
  preparar(db);
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/payment_methods/pm_ArnesTienda' ? { ...j, type: 'card', customer: CUSTOMER } : undefined));
  const pi = await objetoDeStripeMock('/v1/payment_intents/pi_ArnesTienda');
  const eventoBono = {
    ...pi, id: 'pi_ArnesTienda', status: 'succeeded', amount: creado.amount, amount_received: creado.amount, customer: CUSTOMER,
    payment_method: 'pm_ArnesTienda', payment_method_types: ['card', 'link'], setup_future_usage: creado.setup_future_usage ?? null,
    metadata: creado.metadata, created: Math.floor(Date.now() / 1000),
  };
  const r = await entregarEvento('payment_intent.succeeded', eventoBono, 'evt_arnes_bono');
  sinRechazos(r, db);
  assert.equal(r.status, 200, contexto(r, db));
  const upd = unaPeticion('POST', '/v1/payment_intents/pi_ArnesTienda', r, db);
  assert.ok((parametrosDe(upd).metadata as Record<string, unknown>).reciboId, contexto(r, db));
  assert.equal(db.tablas.socios[0].stripe_payment_method_id, 'pm_ArnesTienda', contexto(r, db));
  const suscripciones = db.tablas.suscripciones?.length ?? 0;
  const recibos = db.tablas.recibos?.length ?? 0;
  const duplicate = await entregarEvento('payment_intent.succeeded', eventoBono, 'evt_arnes_bono');
  assert.equal(duplicate.json.duplicate, true, contexto(duplicate, db));
  assert.equal(db.tablas.suscripciones?.length ?? 0, suscripciones, 'una reentrega no duplica la suscripción/bono');
  assert.equal(db.tablas.recibos?.length ?? 0, recibos);
});

/** Lo que Stripe dice que se ha devuelto de la primera sesión del enlace, ya pagada. */
function conDevolucion(reembolsos: () => { status: string; amount: number }[] | 'caida') {
  const conPago = (x: { id: string }) => ({ ...x, payment_intent: `pi_de_${x.id}`, amount_total: 1500 });
  retocar((p, j) => {
    if (p.ruta === '/v1/refunds') {
      const r = reembolsos();
      if (r === 'caida') return { __estado: 400, error: { type: 'invalid_request_error', message: 'no disponible' } };
      return { ...j, data: p.params.get('payment_intent') === 'pi_de_cs_test_ArnesW1' ? r.map((x, i) => ({ id: `re_${i}`, ...x })) : [] };
    }
    if (!p.ruta.startsWith('/v1/checkout/sessions') || p.ruta.endsWith('/expire')) return undefined;
    return Array.isArray(j.data) ? { ...j, data: (j.data as { id: string }[]).map(conPago) } : { ...j, ...conPago(j as { id: string }) };
  });
}

test('2an · enlace de clase: una compra devuelta entera no impide comprar otra vez, y no deja dos pagables', { skip: omitir }, async () => {
  const e = await enlaceDeClase();
  conDevolucion(() => [{ status: 'succeeded', amount: 1500 }]);
  await e.pedir();
  e.sesiones.get('cs_test_ArnesW1')!.status = 'complete';
  const otra = await e.pedir();
  assert.equal(otra.status, 200, contexto(otra, e.db));
  assert.notEqual(otra.json.url, 'https://checkout.stripe.com/cs_test_ArnesW1');
  assert.equal((await e.pedir()).json.url, otra.json.url, 'dos peticiones, la misma sesión');
  assert.equal(e.abiertas().length, 1);
});

test('2ao · enlace de clase: con la devolución parcial o sin confirmar no se abre otro pago', { skip: omitir }, async () => {
  for (const [nombre, reembolsos, estadoEsperado] of [
    ['parcial', () => [{ status: 'succeeded', amount: 500 }], 409],
    ['en marcha', () => [{ status: 'pending', amount: 1500 }], 503],
    ['fallida', () => [{ status: 'failed', amount: 1500 }], 409],
    ['sin poder mirar', () => 'caida' as const, 503],
  ] as const) {
    reiniciar();
    const e = await enlaceDeClase();
    conDevolucion(reembolsos);
    await e.pedir();
    e.sesiones.get('cs_test_ArnesW1')!.status = 'complete';
    const r = await e.pedir();
    assert.equal(r.status, estadoEsperado, `${nombre}: ${contexto(r, e.db)}`);
    if (estadoEsperado === 503) assert.doesNotMatch(r.json.error as string, /has pagado|no se te ha cobrado/i, nombre);
    assert.deepEqual(e.abiertas(), [], nombre);
  }
});

test('2ap · bono y cuota pagados sin entregar: devueltos enteros dejan comprar, por las dos rutas; en duda, ni cobro ni «ya pagado»', { skip: omitir }, async () => {
  const rutas = {
    checkout: (await import('../../app/api/stripe/checkout/route.ts')).POST,
    'checkout-embebido': (await import('../../app/api/public/checkout-embebido/route.ts')).POST,
  };
  for (const [ruta, POST] of Object.entries(rutas)) {
    for (const planId of ['plan-bono', 'plan-mensual']) {
      for (const [devolucion, esperado] of [['succeeded', 200], ['pending', 503], [null, 409]] as const) {
        reiniciar();
        const db = baseEstudio({ planes_tarifa: PLANES, recibos: [] });
        preparar(db);
        const pagada = {
          id: 'cs_pagada', status: 'complete', payment_status: 'paid', payment_intent: 'pi_devuelto', amount_total: 6000,
          created: Math.floor(Date.now() / 1000) - 600, metadata: { studioId: STUDIO, planId, socioId: SOCIA },
        };
        retocar((p, j) => {
          if (p.ruta === '/v1/refunds') return { ...j, data: devolucion ? [{ id: 're_1', status: devolucion, amount: 6000 }] : [] };
          if (p.metodo !== 'GET' || p.ruta !== '/v1/checkout/sessions') return undefined;
          return { ...j, has_more: false, data: p.params.get('status') === 'complete' ? [pagada] : [] };
        });
        const r = await llamar(POST as Manejador, ruta === 'checkout' ? '/api/stripe/checkout' : '/api/public/checkout-embebido', {
          method: 'POST', body: { studioId: STUDIO, planId, socioId: SOCIA }, headers: BEARER,
        });
        const caso = `${ruta} ${planId} ${devolucion}: ${contexto(r, db)}`;
        assert.equal(r.status, esperado, caso);
        if (esperado === 503) assert.doesNotMatch(r.json.error as string, /has pagado|no se te ha cobrado/i, caso);
      }
    }
  }
});

// Con la autorización del tutor exigida, ningún pago online da de alta a una menor: ni el incrustado ni el redirigido.
for (const [ruta, extra] of [
  ['checkout-embebido', {}],
  ['checkout', { bizum: true }],
] as const) {
  for (const [caso, exigida, anios, rechazada] of [
    ['menor, autorización exigida', true, 12, true],
    ['de 16, autorización exigida', true, 16, true],
    ['mayor de edad, autorización exigida', true, 30, false],
    ['menor, sin exigir autorización', false, 12, false],
  ] as const) {
    test(`menores · ${ruta} · invitada ${caso}: ${rechazada ? 'no se cobra ni nace ficha' : 'puede pagar'}`, { skip: omitir }, async () => {
      const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
      const db = baseEstudio({
        planes_tarifa: PLANES,
        sesiones: [{ id: 'ses-menor', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
        plan_tipos_clase: [],
      }, {}, { evaluar_reserva: evaluarSinPlanConSitio });
      db.tablas.studios[0].politica_autorizacion_tutor = exigida;
      preparar(db);
      retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
      const { POST } = ruta === 'checkout'
        ? await import('../../app/api/stripe/checkout/route.ts')
        : await import('../../app/api/public/checkout-embebido/route.ts');
      const nacida = new Date();
      nacida.setFullYear(nacida.getFullYear() - anios);
      const r = await llamar(POST as Manejador, ruta === 'checkout' ? '/api/stripe/checkout' : '/api/public/checkout-embebido', {
        method: 'POST', body: {
          studioId: STUDIO, planId: 'plan-suelta', sesionId: 'ses-menor', socioEmail: 'nueva@example.com', socioNombre: 'Alumna Ficticia',
          socioTelefono: '600000000', fechaNacimiento: nacida.toISOString().slice(0, 10), aceptaCondiciones: true, ...extra,
        },
      });
      const escrituras = peticiones('POST', /.*/);
      assert.equal(db.tablas.socios.length, 1, contexto(r, db));
      if (rechazada) {
        assert.equal(r.status, 422, contexto(r, db));
        assert.equal(r.json.codigo, 'AUTORIZACION_TUTOR_REQUERIDA', contexto(r, db));
        assert.deepEqual(escrituras.map(p => p.ruta), [], 'ni sesión de pago, ni cobro, ni Customer');
      } else {
        sinRechazos(r, db);
        assert.equal(r.status, 200, contexto(r, db));
        assert.ok(escrituras.length > 0, contexto(r, db));
      }
    });
  }
}

// Sin poder leer la política no se sabe si el alta está permitida: no se abre ningún pago salvo que sea seguro.
for (const [ruta, extra] of [['checkout-embebido', {}], ['checkout', { bizum: true }]] as const) {
  for (const [caso, datos, cobra] of [
    ['invitada sin edad declarada', {}, false],
    ['invitada menor por su fecha', { fechaNacimiento: `${new Date().getFullYear() - 12}-01-01` }, false],
    ['invitada adulta por su fecha', { fechaNacimiento: '1990-01-01' }, true],
    ['socia con su sesión', { socioId: SOCIA }, true],
    ['socia con su sesión, sin mandar su ficha', { conSesion: true }, true],
  ] as const) {
    // La ruta redirigida no resuelve la ficha por el token (sin `socioId` es invitada): ese caso no le aplica.
    if (ruta === 'checkout' && 'conSesion' in datos) continue;
    test(`política ilegible · ${ruta} · ${caso}: ${cobra ? 'puede pagar' : 'no se inicia el pago'}`, { skip: omitir }, async () => {
      const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
      const db = baseEstudio({
        planes_tarifa: PLANES,
        sesiones: [{ id: 'ses-ilegible', studio_id: STUDIO, inicio, cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null, capacidad: 10 }],
        plan_tipos_clase: [],
      }, {}, { evaluar_reserva: evaluarSinPlanConSitio });
      const cliente = db.cliente as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
      const original = cliente.from.bind(cliente);
      const rota: Record<string, unknown> = { eq: () => rota, maybeSingle: async () => ({ data: null, error: { message: 'fixture: lectura rota' } }) };
      cliente.from = (t) => {
        const q = original(t);
        return t !== 'studios' ? q : new Proxy(q, {
          get: (o, k: string) => (k === 'select' ? (cols: unknown, ...r: unknown[]) => (String(cols).includes('politica_') ? rota : o.select(cols, ...r)) : o[k]),
        });
      };
      preparar(db);
      retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
      const { POST } = ruta === 'checkout'
        ? await import('../../app/api/stripe/checkout/route.ts')
        : await import('../../app/api/public/checkout-embebido/route.ts');
      const invitada = !('socioId' in datos) && !('conSesion' in datos);
      const r = await llamar(POST as Manejador, ruta === 'checkout' ? '/api/stripe/checkout' : '/api/public/checkout-embebido', {
        method: 'POST', headers: invitada ? {} : BEARER, body: {
          studioId: STUDIO, planId: 'plan-suelta', sesionId: 'ses-ilegible', socioEmail: invitada ? 'nueva@example.com' : USUARIO.email,
          socioNombre: 'Alumna Ficticia', socioTelefono: '600000000', aceptaCondiciones: true, ...datos, ...extra,
        },
      });
      if (cobra) {
        assert.equal(r.status, 200, contexto(r, db));
      } else {
        assert.equal(r.status, 503, contexto(r, db));
        assert.equal(r.json.codigo, 'POLITICA_NO_DISPONIBLE', contexto(r, db));
        assert.deepEqual(peticiones('POST', /.*/).map(p => p.ruta), [], 'nada escrito en Stripe');
      }
    });
  }
}

// Cobrado y la política del estudio no admite el alta: ambas ramas del webhook lo retienen para revisión.
for (const tipo of ['checkout.session.completed', 'payment_intent.succeeded'] as const) {
  test(`webhook ${tipo} · menor sin autorización: recibo para revisar, sin ficha ni entrega, también al repetirse`, { skip: omitir }, async () => {
    const db = baseEstudio({ planes_tarifa: PLANES });
    db.tablas.studios[0].politica_autorizacion_tutor = true;
    // El doble no filtra por correo: sin más fichas, para que la compra sea de alguien sin ella.
    db.tablas.socios = [];
    preparar(db);
    const metadata = { studioId: STUDIO, planId: 'plan-suelta', fechaNacimiento: `${new Date().getFullYear() - 12}-01-01`, socioEmail: 'nueva@example.com', socioNombre: 'Alumna Ficticia' };
    const evento = tipo === 'checkout.session.completed'
      ? {
        ...(await objetoDeStripeMock('/v1/checkout/sessions/cs_test_ArnesMenor')), id: 'cs_test_ArnesMenor000000000000', mode: 'payment', status: 'complete', payment_status: 'paid',
        amount_total: 1500, customer: null, payment_intent: 'pi_ArnesMenor', setup_intent: null, customer_email: 'nueva@example.com', customer_details: null, metadata,
      }
      : {
        ...(await objetoDeStripeMock('/v1/payment_intents/pi_ArnesMenor')), id: 'pi_ArnesMenor00000000000000', status: 'succeeded', amount: 1500, amount_received: 1500,
        customer: null, payment_method: null, metadata: { ...metadata, origen: 'plan_web_embebido' },
      };
    for (const politica of [true, false]) {
      // La segunda vez el ajuste ya está apagado: lo retenido no se entrega solo.
      db.tablas.studios[0].politica_autorizacion_tutor = politica;
      const r = await entregarEvento(tipo, evento as Record<string, unknown>);
      assert.equal(r.status, 200, contexto(r, db));
      assert.equal(db.tablas.socios.length, 0, contexto(r, db));
      assert.equal((db.tablas.suscripciones ?? []).length, 0);
      assert.equal(db.tablas.recibos.length, 1, contexto(r, db));
      assert.deepEqual([db.tablas.recibos[0].socio_id, db.tablas.recibos[0].estado, db.tablas.recibos[0].importe], [null, 'COBRADO', 15]);
    }
    assert.deepEqual(peticiones('POST', '/v1/refunds'), [], 'nunca se devuelve solo');
    const sellado = peticiones('POST', /^\/v1\/payment_intents\/pi_/);
    assert.ok(sellado.length >= 1 && sellado.every(p => parametrosDe(p).metadata !== undefined), contexto(sellado, db));
  });
}
