import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { quienPaga } from './clave-checkout-embebido.ts';
import {
  arrancarArnes, baseEnMemoria, comoAlumna, fueraDeLocal, peticiones, rechazadas, reiniciar, resumen, retocar, stripeMockEnMarcha, usarBase,
  type BaseMemoria,
} from './stripe-mock-arnes.ts';

// ─────────────────────────────────────────────────────────────────────────────
// La MISMA compra, empezada en dos pantallas que no se conocen: otro dispositivo, u otra pestaña a la vez. Tarjeta (un
// PaymentIntent) y Bizum (una página de Stripe) son dos cobros; el Bizum se aprueba en el móvil, así que su página se puede
// pagar aunque nadie la esté mirando. Pase lo que pase, al terminar no puede haber dos que se puedan pagar.
//
// Las dos rutas REALES contra `stripe-mock` (docs/STRIPE-MODO-TEST.md) y un Stripe que aquí sí recuerda sus cobros. Ninguna
// petición lleva `pagoAnterior` ni `paginaDeStripeAnterior`: eso solo lo sabe la pantalla que abrió el cobro.
// ─────────────────────────────────────────────────────────────────────────────
const enMarcha = await stripeMockEnMarcha();
const omitir = enMarcha ? false : 'stripe-mock no está en marcha (ver docs/STRIPE-MODO-TEST.md)';

let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  if (!enMarcha) return;
  await arrancarArnes();
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});

const CUENTA = 'acct_1ArnesPantallas';
const STUDIO = 'studio-pantallas';
const CLASE = 'ses-martes';
const OTRA_CLASE = 'ses-jueves';
const SOCIA = 'soc-pantallas';
const CORREO = 'persona@example.com';
const NO_COBRADO = /no (se )?te (hemos|ha) cobrado|ning[uú]n cargo/i;

// ── Un Stripe que recuerda ──
interface Cobro { id: string; status: string; correo: string | null; importe: number; creado: number; metadata: Record<string, string>; devuelto?: boolean }
interface Stripe {
  cobros: Map<string, Cobro>;
  /** La otra pestaña: se cuela UNA vez, entera, justo antes de esa llamada, o con el cobro ya creado y sin contestar (`creado …`). */
  enMedio?: { en: (llamada: string) => boolean; hacer: () => Promise<unknown> };
  /** Lo que Stripe contesta con un error, sin hacer nada (`GET /v1/checkout/sessions`). */
  falla?: RegExp;
}
const metadataDe = (params: URLSearchParams) => Object.fromEntries([...params].flatMap(([k, v]) => { const m = /^metadata\[(.+)\]$/.exec(k); return m ? [[m[1], v]] : []; }));
const pagado = (c: Cobro) => ['succeeded', 'processing', 'complete'].includes(c.status);

function stripeConMemoria(): Stripe {
  const s: Stripe = { cobros: new Map() };
  const porClave = new Map<string, string>();
  const cargo = (c: Cobro) => (pagado(c) ? { id: `ch_${c.id}`, object: 'charge', refunded: c.devuelto === true, amount: c.importe } : null);
  const comoPi = (j: object, c: Cobro) => ({ ...j, id: c.id, object: 'payment_intent', client_secret: `${c.id}_secret_x`, status: c.status, amount: c.importe, created: c.creado, customer: null, metadata: { ...c.metadata }, latest_charge: cargo(c) });
  const comoCs = (j: object, c: Cobro) => ({
    ...j, id: c.id, object: 'checkout.session', status: c.status, payment_status: c.status === 'complete' ? 'paid' : 'unpaid', url: `https://checkout.stripe.com/${c.id}`, created: c.creado,
    customer_email: c.correo, amount_total: c.importe, metadata: { ...c.metadata }, payment_intent: c.status === 'complete' ? { id: `pi_de_${c.id}`, object: 'payment_intent', latest_charge: cargo(c) } : null,
  });
  retocar(async (p, j) => {
    const m = /^\/v1\/(payment_intents|checkout\/sessions)(?:\/([^/]+)(?:\/(cancel|expire))?)?$/.exec(p.ruta);
    if (!m) return undefined;
    const colarse = async (llamada: string) => {
      const otra = s.enMedio;
      if (!otra?.en(llamada)) return;
      s.enMedio = undefined;
      await otra.hacer();
    };
    await colarse(`${p.metodo} ${p.ruta}`);
    if (s.falla?.test(`${p.metodo} ${p.ruta}`)) return { __estado: 500, error: { type: 'api_error', message: 'Stripe no contesta' } };
    const tipo = m[1] === 'payment_intents' ? 'pi' as const : 'cs' as const;
    const como = tipo === 'pi' ? comoPi : comoCs;
    if (!m[2] && p.metodo === 'POST') {
      const repetido = p.idempotencia ? porClave.get(p.idempotencia) : undefined;
      if (repetido) return { ...como(j, s.cobros.get(repetido)!), __repetida: true };
      const importe = Number(p.params.get('amount') ?? p.params.get('line_items[0][price_data][unit_amount]'));
      const c: Cobro = { id: `${tipo}_test_${s.cobros.size + 1}`, status: tipo === 'pi' ? 'requires_payment_method' : 'open', correo: p.params.get('customer_email'), importe, creado: Math.floor(Date.now() / 1000), metadata: metadataDe(p.params) };
      s.cobros.set(c.id, c);
      if (p.idempotencia) porClave.set(p.idempotencia, c.id);
      const creado = como(j, c);
      await colarse(`creado ${tipo}`);
      return creado;
    }
    if (!m[2]) {
      const correo = p.params.get('customer_details[email]');
      const suyos = [...s.cobros.values()].filter(c => c.id.startsWith(tipo) && c.status === p.params.get('status') && (!correo || c.correo === correo));
      return { ...j, has_more: false, data: suyos.reverse().map(c => como({}, c)) };
    }
    const c = s.cobros.get(m[2]);
    if (!c) return { __estado: 404, error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such object' } };
    if (m[3]) {
      if (pagado(c) || (m[3] === 'expire' && c.status !== 'open')) return { __estado: 400, error: { type: 'invalid_request_error', message: 'ya no se puede cerrar' } };
      c.status = m[3] === 'cancel' ? 'canceled' : 'expired';
    } else if (p.metodo === 'POST') Object.assign(c.metadata, metadataDe(p.params));
    return como(j, c);
  });
  retocar((p, j) => {
    if (p.ruta !== '/v1/refunds' || p.metodo !== 'GET') return undefined;
    const c = [...s.cobros.values()].find(x => x.devuelto && [x.id, `pi_de_${x.id}`].includes(p.params.get('payment_intent') ?? ''));
    return { ...j, has_more: false, data: c ? [{ id: `re_${c.id}`, object: 'refund', status: 'succeeded', amount: c.importe }] : [] };
  });
  return s;
}

// ── El estudio ──
const plan = (id: string, tipo: string, precio: number, sesiones: number) => ({ id, studio_id: STUDIO, nombre: id, precio, activo: true, tipo, sesiones, matricula: 0, es_prueba: false });
interface Escena { db: BaseMemoria; stripe: Stripe }
function escena(conFicha: boolean): Escena {
  reiniciar();
  const enDias = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, stripe_account_id: CUENTA, slug: 'estudio-pantallas', nombre: 'Estudio', subscription_status: 'active' }],
    socios: conFicha ? [{ id: SOCIA, studio_id: STUDIO, auth_user_id: 'usr-1', email: CORREO, nombre: 'Persona', borrado_en: null }] : [],
    planes_tarifa: [plan('suelta', 'PUNTUAL', 15, 1), plan('otra-suelta', 'PUNTUAL', 18, 1), plan('bono-a', 'BONO', 70, 5), plan('bono-b', 'BONO', 120, 10)],
    plan_tipos_clase: [], reservas: [], recibos: [], suscripciones: [], pagos_clase: [], compras_plan_abiertas: [],
    sesiones: [CLASE, OTRA_CLASE].map((id, i) => ({ id, studio_id: STUDIO, inicio: enDias(3 + i), cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null })),
  }, {
    aforo_efectivo: () => ({ data: 10, error: null }),
    estado_venta_tarifa: () => ({ data: 'ABIERTA', error: null }),
    evaluar_reserva: (args) => ({
      data: (args.p_opciones as { exigir_entitlement?: boolean }).exigir_entitlement
        ? { puede: false, codigo: 'sin-plan' } : { puede: true, estado: 'CONFIRMADA', pagador: { origen: 'ninguno' } },
      error: null,
    }),
    registrar_resultado_pago_clase: (a, base) => {
      const f = base.tablas.pagos_clase.find(x => x.id === a.p_id && x.studio_id === a.p_studio_id && x.estado === 'ABIERTO');
      if (f) f.estado = a.p_estado;
      return { data: null, error: null };
    },
  });
  // Lo que la tabla pone sola al insertar.
  for (const tabla of ['pagos_clase', 'compras_plan_abiertas']) {
    const filas = db.tablas[tabla];
    const push = filas.push.bind(filas);
    filas.push = (...nuevas) => push(...nuevas.map(f => ({ payment_intent_id: null, referencia_stripe: null, matricula_centimos: 0, cupo_matricula: false, creado_en: new Date().toISOString(), actualizado_en: new Date().toISOString(), ...f })));
  }
  usarBase(db);
  comoAlumna(conFicha ? { userId: 'usr-1', email: CORREO } : null);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, id: CUENTA, charges_enabled: true, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
  return { db, stripe: stripeConMemoria() };
}

const RUTAS = {
  tarjeta: { url: '/api/public/checkout-embebido', cargar: () => import('../../app/api/public/checkout-embebido/route.ts'), extra: {}, tipo: 'pi' },
  Bizum: { url: '/api/stripe/checkout', cargar: () => import('../../app/api/stripe/checkout/route.ts'), extra: { bizum: true, origen: 'reservar' }, tipo: 'cs' },
} as const;
type Via = keyof typeof RUTAS;
type Cuerpo = Record<string, unknown>;

async function pagar(via: Via, e: Escena, cuerpo: Cuerpo) {
  const { POST } = await RUTAS[via].cargar() as unknown as { POST: (r: unknown) => Promise<Response> };
  const res = await POST(new Peticion(`http://localhost:3001${RUTAS[via].url}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studioId: STUDIO, planId: 'suelta', socioNombre: 'Persona', aceptaCondiciones: true, ...RUTAS[via].extra, ...cuerpo }),
  }));
  const json = await res.json() as Record<string, unknown>;
  const detalle = `${via} ${res.status} ${JSON.stringify(json)}\n${[...e.stripe.cobros.values()].map(c => `${c.id} ${c.status} ${JSON.stringify(c.metadata)}`).join('\n')}\n${resumen()}`;
  assert.deepEqual(rechazadas().map(p => `${p.metodo} ${p.ruta}: ${p.error}`), [], detalle);
  assert.deepEqual(fueraDeLocal(), [], 'nada sale de localhost');
  return { status: res.status, json, detalle };
}
const pagables = (e: Escena) => [...e.stripe.cobros.values()].filter(c => ['requires_payment_method', 'requires_action', 'open'].includes(c.status)).map(c => c.id);
const ultimo = (e: Escena, tipo: 'pi' | 'cs') => [...e.stripe.cobros.values()].filter(c => c.id.startsWith(tipo)).at(-1)!;

// ── Una sola intención de compra, dos pantallas ──
const invitada = { socioEmail: CORREO };
const socia = { socioId: SOCIA };
const MISMA_COMPRA: { que: string; conFicha: boolean; tarjeta: Cuerpo; Bizum: Cuerpo }[] = [
  { que: 'clase suelta sin cuenta', conFicha: false, tarjeta: { ...invitada, sesionId: CLASE }, Bizum: { ...invitada, socioEmail: 'Persona@Example.com', sesionId: CLASE } },
  { que: 'clase suelta con su ficha', conFicha: true, tarjeta: { ...socia, sesionId: CLASE }, Bizum: { ...socia, sesionId: CLASE } },
  { que: 'la misma clase con un bono por un lado y suelta por el otro', conFicha: true, tarjeta: { ...socia, sesionId: CLASE }, Bizum: { ...socia, planId: 'bono-a', sesionId: CLASE } },
  { que: 'la misma clase con dos bonos distintos', conFicha: true, tarjeta: { ...socia, planId: 'bono-b', sesionId: CLASE }, Bizum: { ...socia, planId: 'bono-a', sesionId: CLASE } },
  { que: 'la misma suelta en la tienda, sin clase', conFicha: true, tarjeta: socia, Bizum: socia },
  // Ya estaba protegido (I-033/I-038): que siga.
  { que: 'el mismo bono en la tienda', conFicha: true, tarjeta: { ...socia, planId: 'bono-a' }, Bizum: { ...socia, planId: 'bono-a' } },
];

// ── Dos pestañas a la vez: la segunda entra entera en medio de la primera ──
type Pantalla = { via: Via; cuerpo: Cuerpo };
const CRUCES = ['antes de crear su cobro', 'creado y sin anotar', 'antes de mirar los demás'] as const;

/** Nunca dos pagables. Si justo se cierran la una a la otra, tampoco se queda sin poder pagar: al reintentar hay uno. */
async function cruzar(conFicha: boolean, punto: (typeof CRUCES)[number], primera: Pantalla, segunda: Pantalla) {
  const e = escena(conFicha);
  const { tipo } = RUTAS[primera.via];
  const crear = tipo === 'pi' ? 'POST /v1/payment_intents' : 'POST /v1/checkout/sessions';
  let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
  e.stripe.enMedio = {
    en: llamada => (punto === 'antes de crear su cobro' ? llamada === crear
      : punto === 'creado y sin anotar' ? llamada === `creado ${tipo}`
        : llamada === 'GET /v1/checkout/sessions' && !!ultimo(e, tipo)),
    hacer: async () => { dentro = await pagar(segunda.via, e, segunda.cuerpo); },
  };
  const fuera = await pagar(primera.via, e, primera.cuerpo);
  const otra = dentro as Awaited<ReturnType<typeof pagar>> | null;
  assert.ok(otra, `${punto}: la otra pestaña no llegó a entrar`);
  const detalle = `${punto}: ${pagables(e).join(' y ')}\n${fuera.detalle}\n— la otra: ${otra.detalle}`;
  assert.ok(pagables(e).length <= 1, detalle);
  for (const x of [fuera, otra]) assert.ok(x.status === 200 || (x.status === 409 && x.json.codigo === 'pago-preparandose'), detalle);
  if (pagables(e).length === 0) {
    const otraVez = await pagar(primera.via, e, primera.cuerpo);
    assert.equal(otraVez.status, 200, `${punto}, al reintentar: ${otraVez.detalle}`);
    assert.equal(pagables(e).length, 1, `${punto}, al reintentar: ${otraVez.detalle}`);
  }
}

for (const c of MISMA_COMPRA) {
  for (const [primera, segunda] of [['Bizum', 'tarjeta'], ['tarjeta', 'Bizum']] as const) {
    test(`⚠️ P0 · otro dispositivo · ${c.que}: ${primera} abierto y paga con ${segunda} → solo uno se puede pagar`, { skip: omitir }, async () => {
      const e = escena(c.conFicha);
      const a = await pagar(primera, e, c[primera]);
      assert.equal(a.status, 200, a.detalle);
      const b = await pagar(segunda, e, c[segunda]);
      assert.equal(b.status, 200, b.detalle);
      assert.deepEqual(pagables(e), [ultimo(e, RUTAS[segunda].tipo).id], b.detalle);
    });

    test(`⚠️ P0 · dos pestañas a la vez · ${c.que}: ${segunda} entra mientras se abre el de ${primera} → solo uno se puede pagar`, { skip: omitir }, async () => {
      for (const punto of CRUCES) await cruzar(c.conFicha, punto, { via: primera, cuerpo: c[primera] }, { via: segunda, cuerpo: c[segunda] });
    });

    test(`⚠️ P0 · otro dispositivo · ${c.que}: el ${primera} ya está pagado y sin entregar, y paga con ${segunda} → no hay segundo cobro`, { skip: omitir }, async () => {
      const e = escena(c.conFicha);
      await pagar(primera, e, c[primera]);
      ultimo(e, RUTAS[primera].tipo).status = primera === 'Bizum' ? 'complete' : 'succeeded';
      const b = await pagar(segunda, e, c[segunda]);
      assert.equal(b.status, 409, b.detalle);
      assert.match(String(b.json.codigo), /^(ya-pagado|pago-en-curso)$/, b.detalle);
      assert.doesNotMatch(String(b.json.error), NO_COBRADO);
      assert.deepEqual(pagables(e), [], b.detalle);
    });

    test(`${c.que}: el ${primera} ya se entregó, o se devolvió entero → puede volver a comprar con ${segunda}`, { skip: omitir }, async () => {
      for (const como of ['entregado', 'devuelto'] as const) {
        const e = escena(c.conFicha);
        await pagar(primera, e, c[primera]);
        const antes = ultimo(e, RUTAS[primera].tipo);
        antes.status = primera === 'Bizum' ? 'complete' : 'succeeded';
        if (como === 'devuelto') antes.devuelto = true;
        else e.db.tablas.recibos.push({ id: `rec-web-${antes.id.replace(/^(pi|cs)_(test_)?/, '')}`, studio_id: STUDIO });
        // El desenlace de su fila lo pone el webhook.
        for (const f of e.db.tablas.pagos_clase) f.estado = como === 'entregado' ? 'RESERVADA' : 'REEMBOLSADA';
        const b = await pagar(segunda, e, c[segunda]);
        assert.equal(b.status, 200, `${como}: ${b.detalle}`);
        assert.deepEqual(pagables(e), [ultimo(e, RUTAS[segunda].tipo).id]);
      }
    });
  }
}

test('⚠️ P0 · dos páginas de Stripe de la misma clase (suelta y bono): solo queda la última', { skip: omitir }, async () => {
  const e = escena(true);
  await pagar('Bizum', e, { ...socia, planId: 'bono-a', sesionId: CLASE });
  const b = await pagar('Bizum', e, { ...socia, sesionId: CLASE });
  assert.equal(b.status, 200, b.detalle);
  assert.deepEqual(pagables(e), [ultimo(e, 'cs').id], b.detalle);
});

// ── Lista de espera: con UN bono se apunta, y si se libera una plaza paga la clase ──
const espera = { ...socia, esperaDeSesionId: CLASE };
for (const [que, primera, segunda] of [
  ['el bono A y el bono B', { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-a' } }, { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-b' } }],
  ['el bono de la espera y la clase con tarjeta', { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-a' } }, { via: 'tarjeta', cuerpo: { ...socia, sesionId: CLASE } }],
  ['la clase con tarjeta y el bono de la espera', { via: 'tarjeta', cuerpo: { ...socia, sesionId: CLASE } }, { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-a' } }],
  ['el bono de la espera y la clase con Bizum', { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-a' } }, { via: 'Bizum', cuerpo: { ...socia, sesionId: CLASE } }],
  ['la clase con Bizum y el bono de la espera', { via: 'Bizum', cuerpo: { ...socia, sesionId: CLASE } }, { via: 'tarjeta', cuerpo: { ...espera, planId: 'bono-a' } }],
] as const) {
  test(`⚠️ P0 · lista de espera, dos pestañas a la vez · ${que} → solo uno se puede pagar`, { skip: omitir }, async () => {
    for (const punto of CRUCES) await cruzar(true, punto, primera, segunda);
  });
  test(`⚠️ P0 · lista de espera, otro dispositivo · ${que} → solo el último`, { skip: omitir }, async () => {
    const e = escena(true);
    await pagar(primera.via, e, primera.cuerpo);
    const b = await pagar(segunda.via, e, segunda.cuerpo);
    assert.equal(b.status, 200, b.detalle);
    assert.equal(pagables(e).length, 1, b.detalle);
  });
}

test('⚠️ P0 · lista de espera: el bono que empezó para otra clase y ahora es el de esta se cierra al pagar esta', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    const e = escena(true);
    await pagar('tarjeta', e, { ...socia, planId: 'bono-a', esperaDeSesionId: OTRA_CLASE });
    const bono = await pagar('tarjeta', e, { ...espera, planId: 'bono-a' });
    assert.equal(e.stripe.cobros.size, 1, `es el mismo cobro\n${bono.detalle}`);
    const b = await pagar(via, e, { ...socia, sesionId: CLASE });
    assert.equal(b.status, 200, b.detalle);
    assert.deepEqual(pagables(e), [ultimo(e, RUTAS[via].tipo).id], b.detalle);
  }
});

// ── Dos compras de verdad: las dos se pueden pagar ──
const DOS_COMPRAS: { que: string; conFicha: boolean; Bizum: Cuerpo; tarjeta: Cuerpo }[] = [
  { que: 'dos clases distintas, sin cuenta', conFicha: false, Bizum: { ...invitada, sesionId: CLASE }, tarjeta: { ...invitada, sesionId: OTRA_CLASE } },
  { que: 'dos clases distintas con la misma suelta', conFicha: true, Bizum: { ...socia, sesionId: CLASE }, tarjeta: { ...socia, sesionId: OTRA_CLASE } },
  { que: 'la misma clase para dos personas', conFicha: false, Bizum: { ...invitada, sesionId: CLASE }, tarjeta: { socioEmail: 'otra@example.com', sesionId: CLASE } },
  { que: 'dos sueltas distintas de la tienda', conFicha: true, Bizum: socia, tarjeta: { ...socia, planId: 'otra-suelta' } },
  { que: 'dos bonos distintos de la tienda', conFicha: true, Bizum: { ...socia, planId: 'bono-a' }, tarjeta: { ...socia, planId: 'bono-b' } },
  { que: 'una suelta de la tienda y otra para una clase', conFicha: true, Bizum: socia, tarjeta: { ...socia, sesionId: CLASE } },
  { que: 'un bono de la tienda y una clase suelta', conFicha: true, Bizum: { ...socia, planId: 'bono-a' }, tarjeta: { ...socia, sesionId: CLASE } },
];
for (const c of DOS_COMPRAS) {
  for (const [primera, segunda] of [['Bizum', 'tarjeta'], ['tarjeta', 'Bizum']] as const) {
    test(`dos compras legítimas · ${c.que} (${primera} y ${segunda}): conviven`, { skip: omitir }, async () => {
      const e = escena(c.conFicha);
      await pagar(primera, e, c[primera]);
      const b = await pagar(segunda, e, c[segunda]);
      assert.equal(b.status, 200, b.detalle);
      assert.equal(pagables(e).length, 2, b.detalle);
    });
  }
}

// ── La misma persona, en la web sin entrar y en la app con su sesión ──
// La app sabe quién es (su correo está confirmado): cierra lo que abrió sin entrar. Al revés no: en la web solo hay un correo
// escrito, y con eso no se toca, ni se cuenta, el pago de quien tiene ficha.
for (const via of ['tarjeta', 'Bizum'] as const) {
  test(`⚠️ P0 · empezó con ${via} en la web sin entrar y paga la misma clase en la app: solo queda el de la app`, { skip: omitir }, async () => {
    for (const aLaVez of [false, true]) {
      const e = escena(true);
      const enLaWeb = () => pagar(via, e, { ...invitada, sesionId: CLASE });
      if (aLaVez) e.stripe.enMedio = { en: ll => ll === 'POST /v1/payment_intents', hacer: enLaWeb }; else await enLaWeb();
      const b = await pagar('tarjeta', e, { ...socia, sesionId: CLASE });
      assert.equal(b.status, 200, b.detalle);
      assert.deepEqual(pagables(e), [String(b.json.clientSecret).replace('_secret_x', '')], b.detalle);
    }
  });
}

test('⚠️ con un correo escrito no se toca el pago de quien tiene ficha, ni se dice si lo ha pagado', { skip: omitir }, async () => {
  for (const suya of ['tarjeta', 'Bizum'] as const) {
    for (const pago of ['a-medias', 'hecho']) {
      const e = escena(true);
      await pagar(suya, e, { ...socia, sesionId: CLASE });
      const cobro = ultimo(e, RUTAS[suya].tipo);
      if (pago === 'hecho') cobro.status = suya === 'Bizum' ? 'complete' : 'succeeded';
      const estaba = cobro.status;
      comoAlumna(null);
      const b = await pagar(suya === 'Bizum' ? 'tarjeta' : 'Bizum', e, { ...invitada, sesionId: CLASE });
      assert.deepEqual([b.status, cobro.status], [200, estaba], b.detalle);
    }
  }
});

test('⚠️ sin cuenta, la tarjeta a medias en el banco de otro dispositivo no se cancela por el correo: tampoco se abre el Bizum', { skip: omitir }, async () => {
  const e = escena(false);
  e.stripe.enMedio = { en: ll => ll === 'POST /v1/checkout/sessions', hacer: async () => { await pagar('tarjeta', e, { ...invitada, sesionId: CLASE }); ultimo(e, 'pi').status = 'requires_action'; } };
  const b = await pagar('Bizum', e, { ...invitada, sesionId: CLASE });
  assert.deepEqual([b.status, b.json.codigo], [409, 'pago-a-medias'], b.detalle);
  assert.deepEqual(pagables(e), [ultimo(e, 'pi').id], b.detalle);
});

test('⚠️ el recibo del estudio no es esta compra: su página sigue abierta', { skip: omitir }, async () => {
  const e = escena(false);
  await pagar('Bizum', e, { ...invitada, sesionId: CLASE });
  ultimo(e, 'cs').metadata.reciboId = 'rec-1';
  const b = await pagar('tarjeta', e, { ...invitada, sesionId: CLASE });
  assert.deepEqual([b.status, ultimo(e, 'cs').status], [200, 'open'], b.detalle);
});

test('⚠️ P0 · no se puede mirar o cerrar la página de Bizum: no se entrega el de tarjeta', { skip: omitir }, async () => {
  for (const falla of [/^GET .*\/checkout\/sessions$/, /\/expire$/]) {
    const e = escena(false);
    await pagar('Bizum', e, { ...invitada, sesionId: CLASE });
    e.stripe.falla = falla;
    const b = await pagar('tarjeta', e, { ...invitada, sesionId: CLASE });
    assert.equal(b.status, 503, b.detalle);
    assert.equal(b.json.clientSecret, undefined);
    assert.doesNotMatch(String(b.json.error), NO_COBRADO);
    assert.deepEqual(pagables(e), [ultimo(e, 'cs').id], 'el suyo se cierra; el otro sigue como estaba');
    assert.deepEqual(e.db.tablas.pagos_clase.map(f => f.estado), ['CANCELADO'], 'y su fila, para poder volver a intentarlo');
  }
});

test('quienPaga: la fila de la invitada es la de su correo, sin guardarlo', { skip: omitir }, async () => {
  const e = escena(false);
  await pagar('tarjeta', e, { ...invitada, sesionId: CLASE });
  assert.equal(e.db.tablas.pagos_clase[0].pagador, quienPaga(null, CORREO));
  assert.equal(peticiones('POST', '/v1/payment_intents').length, 1);
});
