import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { quienPaga } from './clave-checkout-embebido.ts';
import { plazaDePICancelado } from './cupo-matricula-abandonado.ts';
import { liberarCupoMatriculaUnaVez } from './matricula-online.ts';
import { hashToken } from '../whatsapp-chat/enlaces.ts';
import {
  arrancarArnes, baseEnMemoria, comoAlumna, fueraDeLocal, rechazadas, reiniciar, resumen, retocar, stripeMockEnMarcha, usarBase,
  type BaseMemoria,
} from './stripe-mock-arnes.ts';

// ─────────────────────────────────────────────────────────────────────────────
// La MISMA compra, empezada en dos pantallas que no se conocen: otro dispositivo, u otra pestaña a la vez. Tarjeta (un
// PaymentIntent) y Bizum (una página de Stripe) son dos cobros; el Bizum se aprueba en el móvil, así que su página se puede
// pagar aunque nadie la esté mirando. Pase lo que pase, al terminar no puede haber dos que se puedan pagar.
//
// Y quien sabe el correo de otra persona y la clase que quiere no puede cerrar su pago, llevárselo ni saber cómo va.
//
// Las dos rutas REALES contra `stripe-mock` (docs/STRIPE-MODO-TEST.md) y un Stripe que aquí sí recuerda sus cobros. Salvo que
// se diga, ninguna petición lleva `pagoAnterior` ni `paginaDeStripeAnterior`: eso solo lo sabe la pantalla que abrió el cobro.
// El turno contra una base de datos de verdad, con dos conexiones: `supabase/tests/intenciones-pago-clase.test.ts`.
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
/** El valor al azar de dos navegadores distintos (`lib/billing/intento-de-pago.ts`). */
const NAVEGADOR = '5a1c0f4e-0000-4000-8000-00000000000a';
const OTRO_NAVEGADOR = '5a1c0f4e-0000-4000-8000-00000000000b';
const NO_COBRADO = /no (se )?te (hemos|ha) cobrado|ning[uú]n cargo/i;

// ── Un Stripe que recuerda ──
interface Cobro { id: string; status: string; correo: string | null; importe: number; creado: number; metadata: Record<string, string>; devuelto?: boolean; pagadoEn?: number }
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
  const porClave = new Map<string, { id: string; pedido: string }>();
  const cargo = (c: Cobro) => (pagado(c) ? { id: `ch_${c.id}`, object: 'charge', refunded: c.devuelto === true, amount: c.importe, created: c.pagadoEn ?? c.creado } : null);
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
      const pedido = `${p.ruta}?${p.params}`;
      // Como Stripe: la misma clave con otros datos no es una repetición, es un error.
      if (repetido && repetido.pedido !== pedido) return { __estado: 400, error: { type: 'idempotency_error', message: `misma clave, otros datos:\n${repetido.pedido}\n${pedido}` } };
      if (repetido) return { ...como(j, s.cobros.get(repetido.id)!), __repetida: true };
      const importe = Number(p.params.get('amount') ?? p.params.get('line_items[0][price_data][unit_amount]'));
      const c: Cobro = { id: `${tipo}_test_${s.cobros.size + 1}`, status: tipo === 'pi' ? 'requires_payment_method' : 'open', correo: p.params.get('customer_email'), importe, creado: Math.floor(Date.now() / 1000), metadata: metadataDe(p.params) };
      s.cobros.set(c.id, c);
      if (p.idempotencia) porClave.set(p.idempotencia, { id: c.id, pedido });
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
function escena(conFicha: boolean, { sinTabla = false, rpcs = {} }: { sinTabla?: boolean; rpcs?: Parameters<typeof baseEnMemoria>[1] } = {}): Escena {
  reiniciar();
  const enDias = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, stripe_account_id: CUENTA, slug: 'estudio-pantallas', nombre: 'Estudio', subscription_status: 'active' }],
    socios: conFicha ? [{ id: SOCIA, studio_id: STUDIO, auth_user_id: 'usr-1', email: CORREO, nombre: 'Persona', borrado_en: null }] : [],
    planes_tarifa: [plan('suelta', 'PUNTUAL', 15, 1), plan('otra-suelta', 'PUNTUAL', 18, 1), plan('bono-a', 'BONO', 70, 5), plan('bono-b', 'BONO', 120, 10),
      { ...plan('prueba', 'PUNTUAL', 9, 1), es_prueba: true }],
    plan_tipos_clase: [], reservas: [], recibos: [], suscripciones: [], pagos_clase: [], compras_plan_abiertas: [], intenciones_pago_clase: [],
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
    ...rpcs,
  }, { unicos: { intenciones_pago_clase: ['studio_id', 'sesion_id', 'identidad'] }, faltan: sinTabla ? ['intenciones_pago_clase'] : [] });
  // Lo que la tabla pone sola al insertar.
  for (const tabla of ['pagos_clase', 'compras_plan_abiertas']) {
    const filas = db.tablas[tabla];
    const push = filas.push.bind(filas);
    filas.push = (...nuevas) => push(...nuevas.map(f => ({ payment_intent_id: null, referencia_stripe: null, matricula_centimos: 0, cupo_matricula: false, creado_en: new Date().toISOString(), actualizado_en: new Date().toISOString(), ...f })));
  }
  const intenciones = db.tablas.intenciones_pago_clase;
  const push = intenciones.push.bind(intenciones);
  intenciones.push = (...nuevas) => push(...nuevas.map(f => ({ referencia_stripe: null, creado_en: new Date().toISOString(), actualizado_en: new Date().toISOString(), ...f })));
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

async function pagar(via: Via, e: Escena, cuerpo: Cuerpo, cabeceras: Record<string, string> = {}) {
  const { POST } = await RUTAS[via].cargar() as unknown as { POST: (r: unknown) => Promise<Response> };
  const res = await POST(new Peticion(`http://localhost:3001${RUTAS[via].url}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras },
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
/** La misma invitada, desde el navegador con el que empezó. */
const aqui = { ...invitada, intentoDePago: NAVEGADOR };
const socia = { socioId: SOCIA };
const MISMA_COMPRA: { que: string; conFicha: boolean; tarjeta: Cuerpo; Bizum: Cuerpo }[] = [
  { que: 'clase suelta sin cuenta, desde el mismo navegador', conFicha: false, tarjeta: { ...aqui, sesionId: CLASE }, Bizum: { ...aqui, socioEmail: 'Persona@Example.com', sesionId: CLASE } },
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
        // Entregado, y después canceló su plaza.
        if (como === 'entregado' && c[primera].sesionId) e.db.tablas.reservas.push({ id: `res-web-${antes.id.replace(/^(pi|cs)_(test_)?/, '')}`, studio_id: STUDIO, estado: 'CANCELADA' });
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
      const enLaWeb = () => pagar(via, e, { ...aqui, sesionId: CLASE });
      if (aLaVez) e.stripe.enMedio = { en: ll => ll === 'POST /v1/payment_intents', hacer: enLaWeb }; else await enLaWeb();
      const b = await pagar('tarjeta', e, { ...socia, sesionId: CLASE });
      assert.equal(b.status, 200, b.detalle);
      assert.deepEqual(pagables(e), [String(b.json.clientSecret).replace('_secret_x', '')], b.detalle);
    }
  });
}

// ── Quien solo sabe el correo ──
const NEUTRO = { codigo: 'pago-empezado' };
/** Lo que se le contesta a quien no demuestra que el pago es suyo. */
function esNeutro(b: Awaited<ReturnType<typeof pagar>>) {
  assert.deepEqual([b.status, b.json.codigo], [409, NEUTRO.codigo], b.detalle);
  for (const campo of ['clientSecret', 'url', 'pi', 'paginaDeStripe']) assert.equal(b.json[campo], undefined, `${campo}\n${b.detalle}`);
}
const COMO_VA: Record<Via, Record<string, string>> = {
  tarjeta: { 'sin pagar': 'requires_payment_method', 'a medias en su banco': 'requires_action', procesándose: 'processing', pagado: 'succeeded' },
  Bizum: { 'sin pagar': 'open', pagado: 'complete' },
};

for (const sinTabla of [false, true]) {
  for (const [quien, conFicha, suya] of [['en la app, con su sesión', true, socia], ['en la web, sin cuenta', false, aqui]] as const) {
    test(`⚠️ P0 · su pago empezó ${quien}, y otra pantalla sin demostrar quién es pide la misma clase → ni se toca, ni se entrega, ni se dice cómo va, ni se abre otro${sinTabla ? ' (sin la tabla)' : ''}`, { skip: omitir }, async () => {
      for (const primera of ['tarjeta', 'Bizum'] as const) {
        const textos = new Set<unknown>();
        for (const [como, status] of Object.entries(COMO_VA[primera])) {
          for (const segunda of ['tarjeta', 'Bizum'] as const) {
            for (const prueba of [{}, { intentoDePago: OTRO_NAVEGADOR }, { abandonaPagoAnterior: true }, { pagoAnterior: 'pi_test_1_secret_inventado', paginaDeStripeAnterior: 'cs_test_inventado' }]) {
              const e = escena(conFicha, { sinTabla });
              await pagar(primera, e, { ...suya, sesionId: CLASE });
              const cobro = ultimo(e, RUTAS[primera].tipo);
              cobro.status = status;
              comoAlumna(null);
              const b = await pagar(segunda, e, { ...invitada, ...prueba, sesionId: CLASE });
              esNeutro(b);
              assert.deepEqual([e.stripe.cobros.size, cobro.status], [1, status], `${como}\n${b.detalle}`);
              textos.add(b.json.error);
            }
          }
        }
        assert.equal(textos.size, 1, 'el mismo texto esté como esté');
      }
    });
  }

  test(`⚠️ P0 · la app y la web sin entrar, a la vez y en los dos órdenes → solo uno se puede pagar, y el de la app no se cierra por un correo${sinTabla ? ' (sin la tabla)' : ''}`, { skip: omitir }, async () => {
    for (const app of ['tarjeta', 'Bizum'] as const) {
      for (const web of ['tarjeta', 'Bizum'] as const) {
        const e = escena(true, { sinTabla });
        const crear = RUTAS[app].tipo === 'pi' ? 'POST /v1/payment_intents' : 'POST /v1/checkout/sessions';
        e.stripe.enMedio = { en: ll => ll === crear, hacer: () => pagar(web, e, { ...invitada, sesionId: CLASE }) };
        const enApp = await pagar(app, e, { ...socia, sesionId: CLASE });
        assert.ok(pagables(e).length <= 1, enApp.detalle);
        if (!sinTabla) assert.deepEqual([enApp.status, pagables(e)], [200, [ultimo(e, RUTAS[app].tipo).id]], enApp.detalle);
      }
    }
  });
}

test('⚠️ dos invitadas a la vez con el mismo correo, desde dos navegadores → solo uno se puede pagar', { skip: omitir }, async () => {
  const suyo = { sesionId: CLASE, ...invitada };
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    for (const segunda of ['tarjeta', 'Bizum'] as const) {
      const e = escena(false);
      const crear = RUTAS[primera].tipo === 'pi' ? 'POST /v1/payment_intents' : 'POST /v1/checkout/sessions';
      let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
      e.stripe.enMedio = { en: ll => ll === crear, hacer: async () => { dentro = await pagar(segunda, e, { ...suyo, intentoDePago: OTRO_NAVEGADOR }); } };
      const a = await pagar(primera, e, { ...suyo, intentoDePago: NAVEGADOR });
      const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
      assert.deepEqual([a.status, b?.status, b?.json.codigo], [200, 409, 'pago-preparandose'], a.detalle);
      assert.deepEqual(pagables(e), [ultimo(e, RUTAS[primera].tipo).id], a.detalle);
    }
  }
});

// ── Lo que sí demuestra que es suyo ──
test('sin cuenta, con lo que solo tiene su pantalla (el secreto del cobro o el id de su página) → lo cierra y sigue', { skip: omitir }, async () => {
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    const e = escena(false);
    const a = await pagar(primera, e, { ...invitada, sesionId: CLASE });
    const prueba = primera === 'tarjeta' ? { pagoAnterior: a.json.clientSecret } : { paginaDeStripeAnterior: a.json.paginaDeStripe };
    const segunda = primera === 'tarjeta' ? 'Bizum' : 'tarjeta';
    const b = await pagar(segunda, e, { ...invitada, ...prueba, sesionId: CLASE });
    assert.equal(b.status, 200, b.detalle);
    assert.deepEqual(pagables(e), [ultimo(e, RUTAS[segunda].tipo).id], b.detalle);
  }
});

test('con la sesión de ese correo, aunque no tenga ficha → cierra lo que empezó sin entrar en otro navegador', { skip: omitir }, async () => {
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    for (const segunda of ['tarjeta', 'Bizum'] as const) {
      const e = escena(false);
      await pagar(primera, e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE });
      const cobro = ultimo(e, RUTAS[primera].tipo);
      comoAlumna({ userId: 'usr-nueva', email: 'otra@example.com' });
      esNeutro(await pagar(segunda, e, { ...invitada, sesionId: CLASE }, { authorization: 'Bearer de-otra' }));
      comoAlumna({ userId: 'usr-nueva', email: CORREO });
      const b = await pagar(segunda, e, { ...invitada, sesionId: CLASE }, { authorization: 'Bearer suya' });
      assert.equal(b.status, 200, b.detalle);
      const queda = pagables(e);
      assert.equal(queda.length, 1, b.detalle);
      // Nunca el MISMO: quien lo empezó escribiendo ese correo conserva cómo reconocerlo.
      assert.notEqual(queda[0], cobro.id, b.detalle);
    }
  }
});

for (const [quien, conFicha, suya, bearer] of [['su ficha', true, socia, {}], ['la sesión de ese correo, sin ficha', false, invitada, { authorization: 'Bearer suya' }]] as const) {
  test(`⚠️ P0 · alguien empezó antes un pago con su correo, y ella paga con ${quien} → no recibe ese cobro, y el suyo no lo toca ni lo ve quien empezó el otro`, { skip: omitir }, async () => {
    for (const primera of ['tarjeta', 'Bizum'] as const) {
      for (const segunda of ['tarjeta', 'Bizum'] as const) {
        for (const abandona of [{}, { abandonaPagoAnterior: true }]) {
          const e = escena(conFicha);
          const ajeno = { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE };
          comoAlumna(null);
          const a = await pagar(primera, e, ajeno);
          const deOtro = ultimo(e, RUTAS[primera].tipo);
          comoAlumna({ userId: conFicha ? 'usr-1' : 'usr-nueva', email: CORREO });
          const b = await pagar(segunda, e, { ...suya, intentoDePago: NAVEGADOR, sesionId: CLASE }, bearer);
          assert.equal(b.status, 200, b.detalle);
          const suyo = ultimo(e, RUTAS[segunda].tipo);
          assert.deepEqual([suyo.id === deOtro.id, pagables(e)], [false, [suyo.id]], b.detalle);
          // Con todo lo que conserva quien empezó el otro.
          comoAlumna(null);
          for (const tercera of ['tarjeta', 'Bizum'] as const) {
            const c = await pagar(tercera, e, { ...ajeno, ...abandona, ...(primera === 'tarjeta' ? { pagoAnterior: a.json.clientSecret } : { paginaDeStripeAnterior: a.json.paginaDeStripe }) });
            esNeutro(c);
            assert.deepEqual(pagables(e), [suyo.id], c.detalle);
          }
        }
      }
    }
  });
}

test('⚠️ P0 · su ficha tiene un correo que no es el de su sesión → no abre, ni cierra, ni cuenta lo que se empezó con ese correo', { skip: omitir }, async () => {
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    for (const segunda of ['tarjeta', 'Bizum'] as const) {
      const e = escena(true);
      await pagar(primera, e, { ...aqui, sesionId: CLASE });
      const deOtra = ultimo(e, RUTAS[primera].tipo);
      comoAlumna({ userId: 'usr-1', email: 'la-de-la-sesion@example.com' });
      esNeutro(await pagar(segunda, e, { ...socia, sesionId: CLASE }));
      assert.deepEqual([pagables(e), e.stripe.cobros.size], [[deOtra.id], 1]);
    }
  }
});

test('⚠️ P0 · por el enlace de WhatsApp: cierra lo que empezó con su ficha, y no lo que alguien empezó con su correo', { skip: omitir }, async () => {
  const token = 'C'.repeat(43);
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    for (const [suyo, cuerpo] of [[true, socia], [false, aqui]] as const) {
      const e = escena(true);
      e.db.tablas.whatsapp_enlaces_pago = [{
        id: 'wa-1', studio_id: STUDIO, socio_id: SOCIA, sesion_id: CLASE, plan_id: 'suelta', importe_centimos: 1500, expira_en: new Date(Date.now() + 3_600_000).toISOString(), contacto_ref: 'c-1', token_hash: hashToken(token),
      }];
      await pagar(primera, e, { ...cuerpo, sesionId: CLASE });
      const antes = ultimo(e, RUTAS[primera].tipo);
      comoAlumna(null);
      const b = await pagar('Bizum', e, { whatsappPagoToken: token, sesionId: CLASE });
      if (!suyo) {
        esNeutro(b);
        assert.deepEqual([pagables(e), e.stripe.cobros.size], [[antes.id], 1], b.detalle);
        continue;
      }
      // Su página de la app y la del enlace comparten clave y vuelven a sitios distintos: Stripe no abre la segunda.
      if (primera === 'Bizum') assert.deepEqual([b.status, b.json.codigo, pagables(e), e.stripe.cobros.size], [409, 'pago-en-curso', [antes.id], 1], b.detalle);
      else assert.deepEqual([b.status, antes.status, pagables(e)], [200, 'canceled', [ultimo(e, 'cs').id]], b.detalle);
    }
  }
});

test('⚠️ P0 · la clase de prueba a medio pagar en otra clase: la cierra quien demuestra que es suya; con solo el correo, ni se toca', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const [quien, puede, cuerpo, correo] of [
      ['su navegador', true, aqui, null], ['otro navegador', false, { ...invitada, intentoDePago: OTRO_NAVEGADOR }, null],
      ['su sesión', true, invitada, CORREO], ['la sesión de otra', false, invitada, 'otra@example.com'],
    ] as const) {
      const e = escena(false);
      await pagar('tarjeta', e, { ...aqui, planId: 'prueba', sesionId: OTRA_CLASE });
      const antes = ultimo(e, 'pi');
      if (correo) comoAlumna({ userId: 'usr-nueva', email: correo });
      const b = await pagar(via, e, { ...cuerpo, planId: 'prueba', sesionId: CLASE }, correo ? { authorization: 'Bearer x' } : {});
      assert.deepEqual([b.status, b.json.codigo, antes.status], puede ? [200, undefined, 'canceled'] : [409, 'prueba-en-curso', 'requires_payment_method'], `${quien}: ${b.detalle}`);
      assert.equal(pagables(e).length, 1, b.detalle);
    }
  }
});

test('⚠️ P0 · con su sesión y su ficha, la clase de prueba a medio pagar en otra clase se cierra, la empezara con la ficha o solo con su correo', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const conSesion of [true, false]) {
      const e = escena(true);
      if (!conSesion) comoAlumna(null);
      const bearer = { authorization: 'Bearer suya' };
      await pagar('tarjeta', e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, planId: 'prueba', sesionId: OTRA_CLASE }, conSesion ? bearer : {});
      const antes = ultimo(e, 'pi');
      assert.equal(antes.metadata.socioId, conSesion ? SOCIA : undefined);
      comoAlumna({ userId: 'usr-1', email: CORREO });
      const b = await pagar(via, e, { ...invitada, planId: 'prueba', sesionId: CLASE }, bearer);
      assert.deepEqual([b.status, antes.status, pagables(e).length], [200, 'canceled', 1], b.detalle);
    }
  }
});

test('sin cuenta, la petición murió sin apuntar su cobro con tarjeta, y vuelve desde otro navegador → no comparten fila, que es la que guarda la matrícula', { skip: omitir }, async () => {
  const e = escena(false);
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  const [fila] = e.db.tablas.pagos_clase;
  Object.assign(fila, { payment_intent_id: null, referencia_stripe: null, creado_en: new Date(Date.now() - 10 * 60_000).toISOString() });
  e.db.tablas.intenciones_pago_clase[0].referencia_stripe = null;
  const b = await pagar('tarjeta', e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE });
  assert.deepEqual([b.status, fila.estado, e.db.tablas.pagos_clase.length], [200, 'CANCELADO', 2], b.detalle);
  assert.notEqual(ultimo(e, 'pi').metadata.pagoClaseId, fila.id, b.detalle);
});

test('⚠️ esa petición había apartado una matrícula gratis: vuelve una sola vez, también cuando se cancela el cobro que nadie recibió', { skip: omitir }, async () => {
  let libres = 5;
  const devueltas = new Set<unknown>();
  const e = escena(false, { rpcs: {
    reservar_matricula: () => { libres--; return { data: 0, error: null }; },
    liberar_cupo_matricula_una_vez: (a) => {
      if (devueltas.has(a.p_clave)) return { data: false, error: null };
      devueltas.add(a.p_clave); libres++;
      return { data: true, error: null };
    },
  } });
  e.db.tablas.planes_tarifa.find(p => p.id === 'suelta')!.matricula = 20;
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  const huerfano = ultimo(e, 'pi');
  const [fila] = e.db.tablas.pagos_clase;
  assert.deepEqual([fila.cupo_matricula, libres], [true, 4]);
  Object.assign(fila, { payment_intent_id: null, referencia_stripe: null, creado_en: new Date(Date.now() - 10 * 60_000).toISOString() });
  e.db.tablas.intenciones_pago_clase[0].referencia_stripe = null;
  const b = await pagar('tarjeta', e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE });
  assert.deepEqual([b.status, libres], [200, 4], b.detalle);
  // Lo que hacen el webhook y el conciliador al ver cancelado el que nadie recibió.
  const retenida = plazaDePICancelado({ id: huerfano.id, status: 'canceled', metadata: huerfano.metadata } as never)!;
  assert.equal(await liberarCupoMatriculaUnaVez(e.db.cliente as never, retenida.clave, retenida.planId, STUDIO), false);
  assert.equal(libres, 4);
});

test('muere con la última plaza de la etapa apartada y sin crear su cobro: al volver, esa plaza sigue siendo para ella', { skip: omitir }, async () => {
  const etapa = 'etapa-1';
  const e = escena(false, { rpcs: {
    // Lo que hace la función de la base: la misma clave, la misma plaza; y si no queda ninguna, no se vende.
    reservar_plaza_etapa: (a, db) => {
      const plazas = db.tablas.launch_stage_plazas;
      const suya = plazas.find(p => p.clave === a.p_clave && p.estado === 'RESERVADA');
      if (suya) return { data: suya.id, error: null };
      if (plazas.some(p => p.stage_id === etapa && p.estado !== 'LIBERADA')) return { data: null, error: { message: 'ETAPA_AGOTADA' } };
      plazas.push({ id: `plaza-${plazas.length + 1}`, stage_id: etapa, studio_id: STUDIO, clave: a.p_clave, stripe_ref: null, estado: 'RESERVADA', expira_en: a.p_expira_en, intento: 0 });
      return { data: plazas.at(-1)!.id, error: null };
    },
    asignar_ref_plaza_etapa: (a, db) => { Object.assign(db.tablas.launch_stage_plazas.find(p => p.id === a.p_plaza_id)!, { stripe_ref: a.p_ref }); return { data: true, error: null }; },
  } });
  e.db.tablas.launch_stage_plazas = [];
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  // Como si hubiera muerto antes de crear el cobro: ni existe en Stripe ni lo sabe nadie.
  e.stripe.cobros.clear();
  const [fila] = e.db.tablas.pagos_clase;
  const [plaza] = e.db.tablas.launch_stage_plazas;
  Object.assign(fila, { payment_intent_id: null, referencia_stripe: null, creado_en: new Date(Date.now() - 10 * 60_000).toISOString() });
  plaza.stripe_ref = null;
  e.db.tablas.intenciones_pago_clase[0].referencia_stripe = null;
  // Las que no son suyas o ya tienen cobro no se tocan.
  const ajenas = [
    { id: 'de-otra-compra', studio_id: STUDIO, clave: 'checkout-embebido-v3-pc-otra', stripe_ref: null },
    { id: 'con-cobro', studio_id: STUDIO, clave: `${String(plaza.clave)}-x`, stripe_ref: 'pi_test_Vivo' },
    { id: 'de-otro-estudio', studio_id: 'studio-otro', clave: plaza.clave, stripe_ref: null },
  ].map(p => ({ ...p, stage_id: 'etapa-2', estado: 'RESERVADA' }));
  e.db.tablas.launch_stage_plazas.push(...ajenas);
  const b = await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  assert.deepEqual([b.status, plaza.estado, pagables(e).length], [200, 'LIBERADA', 1], b.detalle);
  assert.equal(e.db.tablas.launch_stage_plazas.filter(p => p.stage_id === etapa && p.estado === 'RESERVADA').length, 1);
  assert.deepEqual(ajenas.map(p => p.estado), ['RESERVADA', 'RESERVADA', 'RESERVADA']);
});

test('la petición muere con el cobro ya creado y sin apuntar: su navegador puede seguir, y otro no', { skip: omitir }, async () => {
  for (const primera of ['tarjeta', 'Bizum'] as const) {
    for (const segunda of ['tarjeta', 'Bizum'] as const) {
      const e = escena(false);
      await pagar(primera, e, { ...aqui, sesionId: CLASE });
      Object.assign(e.db.tablas.intenciones_pago_clase[0], { referencia_stripe: null, turno: 'la-que-murio' });
      caducarTurno(e);
      esNeutro(await pagar(segunda, e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE }));
      const b = await pagar(segunda, e, { ...aqui, sesionId: CLASE });
      assert.deepEqual([b.status, pagables(e)], [200, [ultimo(e, RUTAS[segunda].tipo).id]], b.detalle);
    }
  }
});

test('⚠️ P0 · paga el suyo, y se le entrega, mientras se le prepara otro igual → el nuevo no se entrega', { skip: omitir }, async () => {
  for (const planId of ['suelta', 'otra-suelta']) {
    const e = escena(false);
    await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
    const antes = ultimo(e, 'pi');
    e.stripe.enMedio = {
      en: ll => ll === 'GET /v1/checkout/sessions',
      hacer: async () => {
        const base = antes.id.replace(/^pi_test_/, '');
        Object.assign(antes, { status: 'succeeded', pagadoEn: Math.floor(Date.now() / 1000) });
        e.db.tablas.recibos.push({ id: `rec-web-${base}`, studio_id: STUDIO });
        e.db.tablas.reservas.push({ id: `res-web-${base}`, studio_id: STUDIO, estado: 'CONFIRMADA' });
        for (const f of e.db.tablas.pagos_clase) f.estado = 'RESERVADA';
      },
    };
    const b = await pagar('tarjeta', e, { ...aqui, planId, sesionId: CLASE });
    assert.deepEqual([b.status, b.json.codigo, b.json.pi, b.json.clientSecret, pagables(e)], [409, 'pago-en-curso', antes.id, undefined, []], b.detalle);
    assert.doesNotMatch(String(b.json.error), NO_COBRADO);
  }
});

test('la compró, la canceló y la vuelve a comprar igual, por el mismo sitio → es otra compra', { skip: omitir }, async () => {
  for (const [via, quien] of [['tarjeta', aqui], ['Bizum', aqui], ['tarjeta', socia], ['Bizum', socia]] as const) {
    const e = escena(quien === socia);
    await pagar(via, e, { ...quien, sesionId: CLASE });
    const antes = ultimo(e, RUTAS[via].tipo);
    const base = antes.id.replace(/^(pi|cs)_(test_)?/, '');
    Object.assign(antes, { status: via === 'Bizum' ? 'complete' : 'succeeded', pagadoEn: Math.floor(Date.now() / 1000) - 7200 });
    e.db.tablas.recibos.push({ id: `rec-web-${base}`, studio_id: STUDIO });
    e.db.tablas.reservas.push({ id: `res-web-${base}`, studio_id: STUDIO, estado: 'CONFIRMADA' });
    for (const f of e.db.tablas.pagos_clase) f.estado = 'RESERVADA';
    const conPlaza = await pagar(via, e, { ...quien, sesionId: CLASE });
    assert.deepEqual([conPlaza.status, pagables(e)], [409, []], conPlaza.detalle);
    e.db.tablas.reservas.at(-1)!.estado = 'CANCELADA';
    const b = await pagar(via, e, { ...quien, sesionId: CLASE });
    assert.deepEqual([b.status, pagables(e).length], [200, 1], b.detalle);
    assert.notEqual(pagables(e)[0], antes.id);
  }
});

test('se pierde la respuesta y vuelve a pulsar desde el mismo navegador → el mismo cobro con tarjeta, o una sola página', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    const e = escena(false);
    await pagar(via, e, { ...aqui, sesionId: CLASE });
    const b = await pagar(via, e, { ...aqui, sesionId: CLASE });
    assert.equal(b.status, 200, b.detalle);
    assert.deepEqual(pagables(e), [ultimo(e, RUTAS[via].tipo).id], b.detalle);
    if (via === 'tarjeta') assert.equal(e.stripe.cobros.size, 1, b.detalle);
  }
});

test('la verificación de su banco a medias, desde el mismo navegador: no se abre el Bizum; si la deja, se cierra y sí', { skip: omitir }, async () => {
  const e = escena(false);
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  const tarjeta = ultimo(e, 'pi');
  tarjeta.status = 'requires_action';
  const b = await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
  assert.deepEqual([b.status, b.json.codigo, pagables(e)], [409, 'pago-a-medias', [tarjeta.id]], b.detalle);
  const c = await pagar('Bizum', e, { ...aqui, sesionId: CLASE, abandonaPagoAnterior: true });
  assert.deepEqual([c.status, tarjeta.status, pagables(e)], [200, 'canceled', [ultimo(e, 'cs').id]], c.detalle);
});

test('⚠️ P0 · a medias en el banco un pago con su correo que no empezó ella: con su sesión no espera a esa verificación; y si justo se aprueba, no se abre otro', { skip: omitir }, async () => {
  for (const [conFicha, cuerpo, bearer] of [[true, socia, {}], [false, invitada, { authorization: 'Bearer suya' }]] as const) {
    for (const via of ['tarjeta', 'Bizum'] as const) {
      for (const seAprueba of [false, true]) {
        const e = escena(conFicha);
        comoAlumna(null);
        await pagar('tarjeta', e, { ...invitada, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE });
        const deOtro = ultimo(e, 'pi');
        deOtro.status = 'requires_action';
        comoAlumna({ userId: conFicha ? 'usr-1' : 'usr-nueva', email: CORREO });
        if (seAprueba) e.stripe.enMedio = { en: ll => ll === `POST /v1/payment_intents/${deOtro.id}/cancel`, hacer: async () => { deOtro.status = 'succeeded'; } };
        const b = await pagar(via, e, { ...cuerpo, sesionId: CLASE }, bearer);
        const queda = pagables(e);
        if (seAprueba) {
          assert.deepEqual([b.status, b.json.codigo, deOtro.status, queda], [409, 'pago-en-curso', 'succeeded', []], b.detalle);
          assert.doesNotMatch(String(b.json.error), NO_COBRADO);
        } else assert.deepEqual([b.status, deOtro.status, queda], [200, 'canceled', [ultimo(e, RUTAS[via].tipo).id]], b.detalle);
      }
    }
  }
});

// ── /reservar con su sesión, sin mandar la ficha: es la misma persona que en la app, tenga la ficha el correo que tenga ──
test('⚠️ P0 · con su sesión en la web, la misma clase desde otro dispositivo y por otro canal → solo uno se puede pagar', { skip: omitir }, async () => {
  const bearer = { authorization: 'Bearer suya' };
  for (const correo of [CORREO, 'la-de-la-sesion@example.com']) {
    const enLaWeb = { socioEmail: correo };
    for (const planId of ['bono-a', 'suelta']) {
      for (const primero of [enLaWeb, socia]) {
        for (const [primera, segunda] of [['tarjeta', 'Bizum'], ['Bizum', 'tarjeta'], ['tarjeta', 'tarjeta'], ['Bizum', 'Bizum']] as const) {
          for (const como of ['sin pagar', 'pagado'] as const) {
            const e = escena(true);
            comoAlumna({ userId: 'usr-1', email: correo });
            const a = await pagar(primera, e, { ...primero, planId, sesionId: CLASE }, bearer);
            assert.equal(a.status, 200, a.detalle);
            if (como === 'pagado') ultimo(e, RUTAS[primera].tipo).status = primera === 'Bizum' ? 'complete' : 'succeeded';
            const b = await pagar(segunda, e, { ...enLaWeb, planId, sesionId: CLASE }, bearer);
            const caso = `${planId}, ${primera} y ${segunda}, ${como}, ${correo}\n${b.detalle}`;
            assert.deepEqual([b.status, pagables(e)], como === 'pagado' ? [409, []] : [200, [ultimo(e, RUTAS[segunda].tipo).id]], caso);
            if (como === 'pagado') assert.match(String(b.json.codigo), /^(ya-pagado|pago-en-curso)$/, caso);
          }
        }
      }
    }
  }
});

// ── Entra con un correo y su ficha tiene otro (lo cambió ella o el estudio): los dos son suyos, y sin entrar puede escribir cualquiera ──
const DE_LA_SESION = 'la-de-la-sesion@example.com';
const entrando = { userId: 'usr-1', email: DE_LA_SESION };
test('⚠️ P0 · su ficha y su sesión tienen correos distintos, y paga también sin entrar con uno u otro → solo uno se puede pagar', { skip: omitir }, async () => {
  for (const sinEntrar of [DE_LA_SESION, CORREO]) {
    for (const conSesion of [{ socioEmail: DE_LA_SESION }, socia]) {
      for (const primeroEntra of [true, false]) {
        for (const [primera, segunda] of [['tarjeta', 'tarjeta'], ['tarjeta', 'Bizum'], ['Bizum', 'tarjeta'], ['Bizum', 'Bizum']] as const) {
          const e = escena(true);
          const paga = (entra: boolean, via: 'tarjeta' | 'Bizum') => {
            comoAlumna(entra ? entrando : null);
            return entra ? pagar(via, e, { ...conSesion, sesionId: CLASE }, { authorization: 'Bearer suya' })
              : pagar(via, e, { socioEmail: sinEntrar, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE });
          };
          assert.equal((await paga(primeroEntra, primera)).status, 200);
          const antes = pagables(e);
          const b = await paga(!primeroEntra, segunda);
          const caso = `${sinEntrar}, ${primeroEntra ? 'entra primero' : 'entra después'}, ${primera} y ${segunda}\n${b.detalle}`;
          // Al entrar se cierra lo que empezó con el correo de esa sesión; el de su ficha no lo demuestra, y entonces no se abre otro.
          if (!primeroEntra && sinEntrar === DE_LA_SESION) assert.deepEqual([b.status, pagables(e)], [200, [ultimo(e, RUTAS[segunda].tipo).id]], caso);
          else { esNeutro(b); assert.deepEqual(pagables(e), antes, caso); }
          assert.ok(turnos(e).every(x => x === null), caso);
        }
      }
    }
  }
});

test('⚠️ P0 · los mismos dos correos, a la vez: quien llega con el turno ocupado espera, y quien lo pierde no entrega su cobro', { skip: omitir }, async () => {
  for (const sinEntrar of [DE_LA_SESION, CORREO]) {
    for (const via of ['tarjeta', 'Bizum'] as const) {
      for (const otra of ['tarjeta', 'Bizum'] as const) {
        for (const seRetrasa of [false, true]) {
          const e = escena(true);
          comoAlumna(entrando);
          let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
          e.stripe.enMedio = {
            en: ll => ll === `creado ${RUTAS[via].tipo}`,
            hacer: async () => { if (seRetrasa) caducarTurno(e); comoAlumna(null); dentro = await pagar(otra, e, { socioEmail: sinEntrar, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE }); },
          };
          const a = await pagar(via, e, { socioEmail: DE_LA_SESION, sesionId: CLASE }, { authorization: 'Bearer suya' });
          const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
          const caso = `${sinEntrar}, ${via} y ${otra}, ${seRetrasa ? 'se retrasa' : 'a tiempo'}\n${a.detalle}\n— la otra: ${b?.detalle}`;
          assert.deepEqual([a.status, (seRetrasa ? a : b!).json.codigo], [seRetrasa ? 409 : 200, 'pago-preparandose'], caso);
          // Con el turno en la mano puede encontrarse, sin entregar, el cobro de la que se ha retrasado: ni lo toca ni abre otro.
          assert.ok(!seRetrasa || b!.status === 200 || ['pago-empezado', 'pago-preparandose'].includes(String(b!.json.codigo)), caso);
          assert.equal(pagables(e).length, seRetrasa && b!.status !== 200 ? 0 : 1, caso);
          assert.ok(turnos(e).every(x => x === null), caso);
        }
      }
    }
  }
});

test('⚠️ P0 · pagado con la ficha de otra persona y Stripe no contesta: con la sesión de ese correo no se le cuenta, ni se abre otro', { skip: omitir }, async () => {
  for (const sinTabla of [false, true]) {
    const e = escena(false, { sinTabla });
    await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
    const deOtra = ultimo(e, 'pi');
    Object.assign(deOtra, { status: 'succeeded', metadata: { ...deOtra.metadata, socioId: 'soc-de-otra' } });
    e.db.tablas.pagos_clase[0].estado = 'PAGADO';
    comoAlumna({ userId: 'usr-nueva', email: CORREO });
    e.stripe.falla = /^GET .*\/payment_intents\/pi_/;
    const b = await pagar('tarjeta', e, { ...invitada, sesionId: CLASE }, { authorization: 'Bearer suya' });
    assert.deepEqual([b.status, b.json.pi, e.stripe.cobros.size], [503, undefined, 1], b.detalle);
    assert.doesNotMatch(String(b.json.error), NO_COBRADO);
  }
});

// ── El turno ──
const turnos = (e: Escena) => e.db.tablas.intenciones_pago_clase.map(f => f.turno ?? null);
const caducarTurno = (e: Escena) => { for (const f of e.db.tablas.intenciones_pago_clase) f.turno_en = new Date(Date.now() - 10 * 60_000).toISOString(); };

test('⚠️ P0 · una petición tarda tanto que otra le toma el turno: su cobro no se entrega y se cierra', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const lenta of [socia, aqui]) {
      const e = escena(lenta === socia);
      let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
      e.stripe.enMedio = { en: ll => ll === `creado ${RUTAS[via].tipo}`, hacer: async () => { caducarTurno(e); dentro = await pagar(via === 'tarjeta' ? 'Bizum' : 'tarjeta', e, { ...lenta, sesionId: CLASE }); } };
      const a = await pagar(via, e, { ...lenta, sesionId: CLASE });
      const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
      assert.ok(b);
      assert.notEqual(a.status, 200, a.detalle);
      assert.equal(a.json.clientSecret ?? a.json.url, undefined);
      assert.ok(!pagables(e).includes(ultimo(e, RUTAS[via].tipo).id), a.detalle);
      // El de la que tomó el turno, si llegó a abrirlo, sigue en pie: la lenta solo cierra el suyo.
      const dela = pagables(e);
      assert.equal(dela.length, b.status === 200 ? 1 : 0, `${a.detalle}\n— la otra: ${b.detalle}`);
    }
  }
});

test('⚠️ P0 · se queda atrás antes de cerrar nada y otra le toma el turno: el cobro que se entregó a la otra sigue en pie', { skip: omitir }, async () => {
  for (const quien of [socia, aqui]) {
    for (const via of ['tarjeta', 'Bizum'] as const) {
      for (const otra of ['tarjeta', 'Bizum'] as const) {
        const e = escena(quien === socia);
        await pagar('Bizum', e, { ...quien, sesionId: CLASE });
        const primera = ultimo(e, 'cs');
        let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
        e.stripe.enMedio = { en: ll => ll === `GET /v1/checkout/sessions/${primera.id}`, hacer: async () => { caducarTurno(e); dentro = await pagar(otra, e, { ...quien, planId: 'otra-suelta', sesionId: CLASE }); } };
        const a = await pagar(via, e, { ...quien, sesionId: CLASE });
        const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
        assert.deepEqual([b?.status, a.status, a.json.codigo], [200, 409, 'pago-preparandose'], `${a.detalle}\n— la otra: ${b?.detalle}`);
        assert.deepEqual(pagables(e), [ultimo(e, RUTAS[otra].tipo).id], a.detalle);
      }
    }
  }
});

test('⚠️ P0 · se queda atrás mientras cierra su bono de la lista de espera: no cancela el cobro que se entregó a la otra', { skip: omitir }, async () => {
  const e = escena(true);
  await pagar('tarjeta', e, { ...espera, planId: 'bono-a' });
  const bono = ultimo(e, 'pi');
  let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
  e.stripe.enMedio = { en: ll => ll === `POST /v1/payment_intents/${bono.id}/cancel`, hacer: async () => { caducarTurno(e); dentro = await pagar('tarjeta', e, { ...socia, planId: 'otra-suelta', sesionId: CLASE }); } };
  const a = await pagar('tarjeta', e, { ...socia, sesionId: CLASE });
  const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
  assert.deepEqual([b?.status, a.status, a.json.codigo], [200, 409, 'pago-preparandose'], `${a.detalle}\n— la otra: ${b?.detalle}`);
  assert.deepEqual([bono.status, pagables(e)], ['canceled', [ultimo(e, 'pi').id]], a.detalle);
});

test('⚠️ P0 · su bono de la lista de espera, en la app, y después paga la clase en la web con su sesión → solo uno se puede pagar', { skip: omitir }, async () => {
  for (const planId of ['suelta', 'bono-b']) {
    for (const via of ['tarjeta', 'Bizum'] as const) {
      const e = escena(true);
      await pagar('tarjeta', e, { ...espera, planId: 'bono-a' });
      const bono = ultimo(e, 'pi');
      const b = await pagar(via, e, { ...invitada, planId, sesionId: CLASE }, { authorization: 'Bearer suya' });
      assert.deepEqual([b.status, bono.status, pagables(e)], [200, 'canceled', [ultimo(e, RUTAS[via].tipo).id]], `${planId}\n${b.detalle}`);
    }
  }
});

// ── El bono con el que se apunta a la lista de espera de una clase, en la app, y esa misma clase sin entrar ──
const bonoDeEspera = (e: Escena, sesion: { userId: string; email: string }) => { comoAlumna(sesion); return pagar('tarjeta', e, { ...espera, planId: 'bono-a' }); };
const claseSinEntrar = (e: Escena, via: Via, socioEmail = CORREO) => { comoAlumna(null); return pagar(via, e, { socioEmail, intentoDePago: OTRO_NAVEGADOR, sesionId: CLASE }); };
const deSuCuenta = { userId: 'usr-1', email: CORREO };

test('⚠️ P0 · su bono de la lista de espera sin pagar, a medias o pagado y sin entregar, y paga esa clase sin entrar → no se abre otro, ni se toca, ni se dice cómo va', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    const textos = new Set<unknown>();
    for (const status of Object.values(COMO_VA.tarjeta)) {
      const e = escena(true);
      assert.equal((await bonoDeEspera(e, deSuCuenta)).status, 200);
      const bono = ultimo(e, 'pi');
      bono.status = status;
      const b = await claseSinEntrar(e, via);
      esNeutro(b);
      assert.deepEqual([e.stripe.cobros.size, bono.status], [1, status], b.detalle);
      assert.ok(turnos(e).every(x => x === null), b.detalle);
      textos.add(b.json.error);
    }
    assert.equal(textos.size, 1, 'el mismo texto, esté como esté');
  }
});

test('su bono de la lista de espera ya entregado, cancelado o devuelto, el de la espera de otra clase y el de la tienda no le impiden pagar la clase sin entrar', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const caso of ['entregado', 'cancelado', 'devuelto', 'de otra clase', 'de la tienda'] as const) {
      const e = escena(true);
      const a = await pagar('tarjeta', e, { ...socia, planId: 'bono-a', ...(caso === 'de la tienda' ? {} : { esperaDeSesionId: caso === 'de otra clase' ? OTRA_CLASE : CLASE }) });
      assert.equal(a.status, 200, a.detalle);
      const bono = ultimo(e, 'pi');
      if (caso === 'cancelado') bono.status = 'canceled';
      if (caso === 'entregado' || caso === 'devuelto') bono.status = 'succeeded';
      if (caso === 'devuelto') bono.devuelto = true;
      if (caso === 'entregado') e.db.tablas.recibos.push({ id: `rec-web-${bono.id.replace(/^pi_(test_)?/, '')}`, studio_id: STUDIO });
      const b = await claseSinEntrar(e, via);
      assert.equal(b.status, 200, `${caso}\n${b.detalle}`);
    }
  }
});

test('⚠️ P0 · empezó a pagar la clase sin entrar y, con su sesión, compra el bono para su lista de espera → se cierra si lleva el correo de su sesión; si solo es el de su ficha, no se abre', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const [sesion, socioEmail, demuestra] of [[deSuCuenta, CORREO, true], [entrando, DE_LA_SESION, true], [entrando, CORREO, false]] as const) {
      const e = escena(true);
      assert.equal((await claseSinEntrar(e, via, socioEmail)).status, 200);
      const antes = ultimo(e, RUTAS[via].tipo);
      const b = await bonoDeEspera(e, sesion);
      const caso = `${via}, sesión ${sesion.email}, pagó ${socioEmail}\n${b.detalle}`;
      if (demuestra) assert.deepEqual([b.status, pagables(e)], [200, [ultimo(e, 'pi').id]], caso);
      else { esNeutro(b); assert.deepEqual(pagables(e), [antes.id], caso); }
    }
  }
});

test('⚠️ P0 · la clase ya pagada sin entrar y sin entregar, y compra el bono para su lista de espera → no hay segundo cobro', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    const e = escena(true);
    await claseSinEntrar(e, via);
    ultimo(e, RUTAS[via].tipo).status = via === 'Bizum' ? 'complete' : 'succeeded';
    const b = await bonoDeEspera(e, deSuCuenta);
    assert.equal(b.status, 409, b.detalle);
    assert.deepEqual(pagables(e), [], b.detalle);
  }
});

test('⚠️ P0 · los dos a la vez, el bono de la lista de espera con su sesión y la clase sin entrar → nunca dos que se puedan pagar', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const primeroElBono of [true, false]) {
      for (const [sesion, socioEmail] of [[deSuCuenta, CORREO], [entrando, CORREO], [entrando, DE_LA_SESION]] as const) {
        for (const punto of CRUCES) {
          const e = escena(true);
          const bono = () => bonoDeEspera(e, sesion);
          const clase = () => claseSinEntrar(e, via, socioEmail);
          const tipo = primeroElBono ? 'pi' : RUTAS[via].tipo;
          const crear = tipo === 'pi' ? 'POST /v1/payment_intents' : 'POST /v1/checkout/sessions';
          let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
          e.stripe.enMedio = {
            en: ll => (punto === 'antes de crear su cobro' ? ll === crear : punto === 'creado y sin anotar' ? ll === `creado ${tipo}` : ll === 'GET /v1/checkout/sessions' && !!ultimo(e, tipo)),
            hacer: async () => { dentro = await (primeroElBono ? clase : bono)(); comoAlumna(primeroElBono ? sesion : null); },
          };
          const fuera = await (primeroElBono ? bono : clase)();
          const otra = dentro as Awaited<ReturnType<typeof pagar>> | null;
          const caso = `${via}, ${primeroElBono ? 'el bono' : 'la clase'} primero, sesión ${sesion.email}, paga ${socioEmail}, ${punto}\n${fuera.detalle}\n— la otra: ${otra?.detalle}`;
          assert.ok(otra, caso);
          assert.ok(pagables(e).length <= 1, caso);
          for (const x of [fuera, otra]) assert.ok([200, 409].includes(x.status), caso);
        }
      }
    }
  }
});

test('⚠️ dos peticiones que reciben de Stripe el MISMO cobro, y la primera pierde el turno: no lo cierra, que es el de la otra', { skip: omitir }, async () => {
  const e = escena(false);
  let dentro: Awaited<ReturnType<typeof pagar>> | null = null;
  e.stripe.enMedio = { en: ll => ll === 'creado cs', hacer: async () => { caducarTurno(e); dentro = await pagar('Bizum', e, { ...aqui, sesionId: CLASE }); } };
  const a = await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
  const b = dentro as Awaited<ReturnType<typeof pagar>> | null;
  assert.deepEqual([a.status, a.json.codigo, b?.status, e.stripe.cobros.size, pagables(e)], [409, 'pago-preparandose', 200, 1, [ultimo(e, 'cs').id]], a.detalle);
});

test('⚠️ P0 · la base falla con el cobro ya creado: no se entrega, y al volver a intentarlo hay uno', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const al of ['apuntarlo', 'comprobar el turno'] as const) {
      const e = escena(false);
      const fallar = async () => e.db.fallarSiguienteEscritura('intenciones_pago_clase', 'update');
      e.stripe.enMedio = { en: ll => (al === 'apuntarlo' ? ll === 'GET /v1/checkout/sessions' && !!ultimo(e, RUTAS[via].tipo) : ll === `creado ${RUTAS[via].tipo}`), hacer: fallar };
      const a = await pagar(via, e, { ...aqui, sesionId: CLASE });
      assert.deepEqual([a.status, a.json.codigo, a.json.clientSecret ?? a.json.url], [409, 'pago-preparandose', undefined], a.detalle);
      // Sin saber si el turno es suyo no lo cierra: puede ser el mismo que tiene otra petición. Nadie lo ha recibido.
      assert.equal(pagables(e).length, al === 'apuntarlo' ? 0 : 1, a.detalle);
      const b = await pagar(via, e, { ...aqui, sesionId: CLASE });
      assert.deepEqual([b.status, pagables(e).length], [200, 1], b.detalle);
    }
  }
});

test('⚠️ P0 · la base falla antes de cerrar el que tenía: ni se cierra ni se abre otro', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    const e = escena(false);
    await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
    const antes = ultimo(e, 'cs');
    e.stripe.enMedio = { en: ll => ll === `GET /v1/checkout/sessions/${antes.id}`, hacer: async () => e.db.fallarSiguienteEscritura('intenciones_pago_clase', 'update') };
    const a = await pagar(via, e, { ...aqui, planId: 'otra-suelta', sesionId: CLASE });
    assert.deepEqual([a.status, a.json.codigo, pagables(e), e.stripe.cobros.size], [503, 'error', [antes.id], 1], a.detalle);
  }
});

test('una petición que acaba sin cobro suelta el turno y deja el de antes como estaba', { skip: omitir }, async () => {
  const e = escena(false);
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  const tarjeta = ultimo(e, 'pi');
  const cambiado = await pagar('Bizum', e, { ...aqui, sesionId: CLASE, totalMostradoCentimos: 1 });
  assert.deepEqual([cambiado.status, cambiado.json.codigo], [409, 'total-cambiado'], cambiado.detalle);
  assert.deepEqual([pagables(e), turnos(e)], [[tarjeta.id], [null]], cambiado.detalle);
  esNeutro(await pagar('Bizum', e, { ...invitada, sesionId: CLASE }));
  assert.deepEqual(turnos(e), [null]);
  e.stripe.falla = /^POST \/v1\/checkout\/sessions$/;
  const roto = await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
  assert.equal(roto.status, 500, roto.detalle);
  assert.deepEqual(turnos(e), [null]);
  e.stripe.falla = undefined;
  assert.equal((await pagar('Bizum', e, { ...aqui, sesionId: CLASE })).status, 200);
});

test('⚠️ P0 · el turno de alguien que está pagando no se toma, ni con su sesión', { skip: omitir }, async () => {
  const e = escena(true);
  await pagar('tarjeta', e, { ...socia, sesionId: CLASE });
  Object.assign(e.db.tablas.intenciones_pago_clase[0], { turno: 'otra', turno_en: new Date().toISOString() });
  const b = await pagar('Bizum', e, { ...socia, sesionId: CLASE });
  assert.deepEqual([b.status, b.json.codigo, e.stripe.cobros.size], [409, 'pago-preparandose', 1], b.detalle);
  assert.deepEqual(turnos(e), ['otra'], 'ni se suelta el de otra');
});

test('⚠️ P0 · pagado y entregado: mientras su plaza siga viva, o acabe de entregarse, no se cobra otra vez; si no la tuvo, puede volver', { skip: omitir }, async () => {
  for (const via of ['tarjeta', 'Bizum'] as const) {
    for (const [reserva, hace, puede] of [['CONFIRMADA', 60, false], ['CONFIRMADA', 7200, false], [null, 60, false], [null, 7200, true], ['CANCELADA', 60, true]] as const) {
      const e = escena(false);
      await pagar(via, e, { ...aqui, sesionId: CLASE });
      const cobro = ultimo(e, RUTAS[via].tipo);
      cobro.status = via === 'Bizum' ? 'complete' : 'succeeded';
      cobro.pagadoEn = Math.floor(Date.now() / 1000) - hace;
      const base = cobro.id.replace(/^(pi|cs)_(test_)?/, '');
      e.db.tablas.recibos.push({ id: `rec-web-${base}`, studio_id: STUDIO });
      if (reserva) e.db.tablas.reservas.push({ id: `res-web-${base}`, studio_id: STUDIO, estado: reserva });
      for (const f of e.db.tablas.pagos_clase) f.estado = 'RESERVADA';
      const b = await pagar(via === 'Bizum' ? 'tarjeta' : 'Bizum', e, { ...aqui, sesionId: CLASE });
      assert.equal(b.status, puede ? 200 : 409, `${via} ${reserva} hace ${hace} s\n${b.detalle}`);
      assert.equal(pagables(e).length, puede ? 1 : 0, b.detalle);
    }
  }
});

test('⚠️ P0 · paga su página de Bizum, y se le entrega, justo mientras se cierra: no se abre otro cobro', { skip: omitir }, async () => {
  for (const [via, quien] of [['tarjeta', socia], ['Bizum', socia], ['tarjeta', aqui], ['Bizum', aqui]] as const) {
    const e = escena(quien === socia);
    await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
    const suya = ultimo(e, 'cs');
    e.stripe.enMedio = {
      en: ll => ll === `POST /v1/checkout/sessions/${suya.id}/expire`,
      hacer: async () => {
        const base = suya.id.replace(/^cs_test_/, '');
        Object.assign(suya, { status: 'complete', pagadoEn: Math.floor(Date.now() / 1000) });
        e.db.tablas.recibos.push({ id: `rec-web-${base}`, studio_id: STUDIO });
        e.db.tablas.reservas.push({ id: `res-web-${base}`, studio_id: STUDIO, estado: 'CONFIRMADA' });
      },
    };
    // Con otro plan, para que Stripe no devuelva la misma página.
    const b = await pagar(via, e, { ...quien, planId: 'otra-suelta', sesionId: CLASE });
    assert.deepEqual([pagables(e), b.json.clientSecret ?? b.json.url], [[], undefined], b.detalle);
    assert.doesNotMatch(String(b.json.error), NO_COBRADO);
    assert.deepEqual([b.status, b.json.codigo], [409, 'ya-pagado'], b.detalle);
  }
});

test('⚠️ el recibo del estudio no es esta compra: su página sigue abierta', { skip: omitir }, async () => {
  const e = escena(false);
  e.stripe.cobros.set('cs_test_recibo', { id: 'cs_test_recibo', status: 'open', correo: CORREO, importe: 1500, creado: Math.floor(Date.now() / 1000), metadata: { studioId: STUDIO, reciboId: 'rec-1', sesionId: CLASE } });
  const b = await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  assert.deepEqual([b.status, e.stripe.cobros.get('cs_test_recibo')!.status], [200, 'open'], b.detalle);
});

test('⚠️ P0 · no se puede mirar o cerrar la página de Bizum: no se abre el de tarjeta', { skip: omitir }, async () => {
  for (const falla of [/^GET .*\/checkout\/sessions\/cs_/, /^GET .*\/checkout\/sessions$/, /\/expire$/]) {
    const e = escena(false);
    await pagar('Bizum', e, { ...aqui, sesionId: CLASE });
    e.stripe.falla = falla;
    const b = await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
    assert.equal(b.status, 503, b.detalle);
    assert.equal(b.json.clientSecret, undefined);
    assert.doesNotMatch(String(b.json.error), NO_COBRADO);
    assert.equal(e.stripe.cobros.size, 1, b.detalle);
    e.stripe.falla = undefined;
    assert.equal((await pagar('tarjeta', e, { ...aqui, sesionId: CLASE })).status, 200, 'y al volver a intentarlo, sí');
  }
});

test('lo que se guarda no lleva ni el correo ni el valor del navegador, y con sesión y sin ella es la misma fila', { skip: omitir }, async () => {
  const e = escena(true);
  await pagar('tarjeta', e, { ...aqui, sesionId: CLASE });
  const [fila] = e.db.tablas.intenciones_pago_clase;
  assert.equal(fila.identidad, quienPaga(null, CORREO));
  assert.doesNotMatch(JSON.stringify(fila), new RegExp(`${CORREO}|${NAVEGADOR}`, 'i'));
  // En Stripe, del navegador solo un hash; y con su ficha, nada.
  assert.match(ultimo(e, 'pi').metadata.intento, /^[0-9a-f]{64}$/);
  await pagar('Bizum', e, { ...socia, sesionId: CLASE });
  assert.deepEqual(e.db.tablas.intenciones_pago_clase.map(f => [f.identidad, f.referencia_stripe]), [[quienPaga(null, CORREO), ultimo(e, 'cs').id]]);
  assert.equal(ultimo(e, 'cs').metadata.intento, undefined);
  assert.equal(e.db.tablas.pagos_clase[0].pagador, quienPaga(null, CORREO));
});
