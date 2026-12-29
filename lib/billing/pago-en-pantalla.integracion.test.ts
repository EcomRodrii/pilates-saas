import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { quienPaga } from './clave-checkout-embebido.ts';
import {
  arrancarArnes, baseEnMemoria, comoAlumna, ecoAlCrear, fueraDeLocal, parametrosDe, peticiones, rechazadas, reiniciar, resumen, retocar, stripeMockEnMarcha, usarBase,
  type BaseMemoria,
} from './stripe-mock-arnes.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Vuelve a «Tus datos» con un cobro ya empezado en esa pantalla y continúa. Las dos rutas de cobro REALES, contra
// `stripe-mock` (docs/STRIPE-MODO-TEST.md):
//   · si ese cobro se hizo (la respuesta se perdió), nunca se le dice «no te hemos cobrado»: lo que contesta la
//     plaza —«se acaba de llenar», porque la ha ocupado ella— no puede ir por delante de lo que dice Stripe;
//   · si lo dejó en la verificación del banco, se cancela SOLO ese cobro y se sigue, sin esperar diez minutos;
//   · y si Stripe no lo aclara, ni se afirma nada ni se abre otro.
// ─────────────────────────────────────────────────────────────────────────────
const enMarcha = await stripeMockEnMarcha();
const omitir = enMarcha ? false : 'stripe-mock no está en marcha (ver docs/STRIPE-MODO-TEST.md)';

let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  if (!enMarcha) return;
  await arrancarArnes();
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});

const CUENTA = 'acct_1ArnesPantalla';
const STUDIO = 'studio-pantalla';
const CLASE = 'ses-pantalla';
const CORREO = 'invitada@example.com';
const PI = 'pi_PantallaAntes';
const SECRETO = `${PI}_secret_deSuPantalla`;
const FILA = 'pc-pantalla';
const NO_COBRADO = /no (se )?te (hemos|ha) cobrado|ning[uú]n cargo/i;

interface Cobro { status: string; correo?: string; ilegible?: boolean; cargo?: { refunded: boolean; amount: number }; alCancelar?: 'pagado' | 'nada'; sesionId?: string }

/** El cobro que dejó en pantalla, con su fila de `pagos_clase`, y lo que queda de sitio en la clase. */
function preparar(cobro: Cobro, clase: { llena?: boolean; filaDe?: string | null } = {}): BaseMemoria {
  reiniciar();
  const correo = cobro.correo ?? CORREO;
  const filaDe = clase.filaDe === undefined ? correo : clase.filaDe;
  const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, stripe_account_id: CUENTA, slug: 'estudio-pantalla', nombre: 'Estudio', subscription_status: 'active' }],
    socios: [],
    planes_tarifa: [{ id: 'plan-suelta', studio_id: STUDIO, nombre: 'Clase suelta', precio: 15, activo: true, tipo: 'BONO', sesiones: 1, matricula: 0, es_prueba: false }],
    plan_tipos_clase: [],
    sesiones: [{ id: CLASE, studio_id: STUDIO, inicio: hace(-3 * 1440), cancelada: false, tipo_clase_id: 'tc-1', precio_puntual: null }],
    reservas: clase.llena ? [{ id: 'res-ultima', studio_id: STUDIO, sesion_id: CLASE, estado: 'CONFIRMADA' }] : [],
    pagos_clase: [
      ...(filaDe ? [{
        id: FILA, studio_id: STUDIO, pagador: quienPaga(null, filaDe), socio_id: null, sesion_id: CLASE, plan_id: 'plan-suelta', codigo_descuento_id: null, spot_id: null,
        importe_centimos: 1500, matricula_centimos: 0, cupo_matricula: false, estado: 'ABIERTO', payment_intent_id: PI, referencia_stripe: PI, creado_en: hace(2), actualizado_en: hace(2),
      }] : []),
      // Otra persona pagando la misma clase: nadie la toca.
      { id: 'pc-de-otra', studio_id: STUDIO, pagador: quienPaga(null, 'otra@example.com'), socio_id: null, sesion_id: CLASE, plan_id: 'plan-suelta', codigo_descuento_id: null, spot_id: null,
        importe_centimos: 1500, matricula_centimos: 0, cupo_matricula: false, estado: 'ABIERTO', payment_intent_id: 'pi_DeOtraPersona', referencia_stripe: 'pi_DeOtraPersona', creado_en: hace(2), actualizado_en: hace(2) },
    ],
  }, {
    aforo_efectivo: () => ({ data: 1, error: null }),
    estado_venta_tarifa: () => ({ data: 'ABIERTA', error: null }),
    // Con ficha: sin plan que la cubra y con sitio, que es cuando se le vende la clase.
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
  usarBase(db);
  comoAlumna(null);
  retocar((p, j) => (p.ruta === `/v1/accounts/${CUENTA}` ? { ...j, id: CUENTA, charges_enabled: true, capabilities: { ...(j.capabilities as object), bizum_payments: 'active' } } : undefined));
  ecoAlCrear('/v1/checkout/sessions', '/v1/payment_intents', '/v1/customers');
  let status = cobro.status;
  retocar((p, j) => {
    if (p.metodo === 'POST' && p.ruta === '/v1/payment_intents') return { ...j, id: 'pi_PantallaNuevo', client_secret: 'pi_PantallaNuevo_secret_x', status: 'requires_payment_method' };
    if (p.ruta !== `/v1/payment_intents/${PI}` && p.ruta !== `/v1/payment_intents/${PI}/cancel`) return undefined;
    if (cobro.ilegible) return { __estado: 500, error: { type: 'api_error', message: 'Stripe no contesta' } };
    if (p.ruta.endsWith('/cancel')) {
      if (cobro.alCancelar) {
        if (cobro.alCancelar === 'pagado') status = 'succeeded';
        return { __estado: 400, error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'You cannot cancel this PaymentIntent.' } };
      }
      status = 'canceled';
    }
    return {
      ...j, id: PI, client_secret: SECRETO, status, amount: 1500, latest_charge: cobro.cargo ? { id: 'ch_Pantalla', object: 'charge', ...cobro.cargo } : null,
      metadata: { origen: 'plan_web_embebido', studioId: STUDIO, planId: 'plan-suelta', sesionId: cobro.sesionId ?? CLASE, socioEmail: correo, cupoMatriculaReservado: '1' },
    };
  });
  return db;
}

const RUTAS = {
  tarjeta: { url: '/api/public/checkout-embebido', cargar: () => import('../../app/api/public/checkout-embebido/route.ts'), crea: '/v1/payment_intents', extra: {} },
  Bizum: { url: '/api/stripe/checkout', cargar: () => import('../../app/api/stripe/checkout/route.ts'), crea: '/v1/checkout/sessions', extra: { bizum: true, origen: 'reservar' } },
} as const;
type Via = keyof typeof RUTAS;

async function continuar(via: Via, db: BaseMemoria, mas: Record<string, unknown> = {}) {
  const ruta = RUTAS[via];
  const { POST } = await ruta.cargar() as unknown as { POST: (r: unknown) => Promise<Response> };
  const res = await POST(new Peticion(`http://localhost:3001${ruta.url}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studioId: STUDIO, planId: 'plan-suelta', sesionId: CLASE, socioEmail: CORREO, socioNombre: 'Invitada', aceptaCondiciones: true, pagoAnterior: SECRETO, ...ruta.extra, ...mas }),
  }));
  const json = await res.json() as Record<string, unknown>;
  const detalle = `${res.status} ${JSON.stringify(json)}\n${resumen()}\n${db.consultas.join('\n')}`;
  assert.deepEqual(rechazadas().map(p => `${p.metodo} ${p.ruta}: ${p.error}`), [], detalle);
  assert.deepEqual(fueraDeLocal(), [], 'nada sale de localhost');
  return { status: res.status, json, detalle };
}
const creados = (via: Via) => peticiones('POST', RUTAS[via].crea).length;
const cancelados = () => peticiones('POST', /\/cancel$/).map(p => p.ruta);
const fila = (db: BaseMemoria, id = FILA) => db.tablas.pagos_clase.find(f => f.id === id)?.estado;
const liberadas = (db: BaseMemoria) => db.rpcsLlamadas.filter(r => r.nombre === 'liberar_plaza_etapa_por_ref').map(r => r.args.p_ref);

for (const via of ['tarjeta', 'Bizum'] as const) {
  // ── P0: se cobró y se perdió la respuesta ──
  for (const status of ['succeeded', 'processing', 'requires_capture']) {
    test(`⚠️ ${via} · el cobro de su pantalla está «${status}» y la clase ya sale llena: es su pago, no «no te hemos cobrado»`, { skip: omitir }, async () => {
      const db = preparar({ status }, { llena: true });
      const r = await continuar(via, db, { abandonaPagoAnterior: true });
      assert.equal(r.status, 409, r.detalle);
      assert.deepEqual([r.json.codigo, r.json.pi], ['pago-en-curso', PI], r.detalle);
      assert.doesNotMatch(String(r.json.error), NO_COBRADO);
      assert.deepEqual([creados(via), cancelados()], [0, []], 'ni otro cobro ni tocar el suyo');
      assert.equal(fila(db), 'ABIERTO');
    });
  }

  for (const llena of [true, false]) {
    test(`⚠️ ${via} · Stripe no dice cómo quedó (${llena ? 'clase llena' : 'con sitio'}): no se afirma nada ni se abre otro cobro`, { skip: omitir }, async () => {
      const db = preparar({ status: 'succeeded', ilegible: true }, { llena });
      const r = await continuar(via, db, { abandonaPagoAnterior: true });
      assert.equal(r.status, 503, r.detalle);
      assert.doesNotMatch(String(r.json.error), NO_COBRADO);
      assert.deepEqual([creados(via), cancelados()], [0, []]);
      assert.equal(fila(db), 'ABIERTO');
    });
  }

  test(`⚠️ ${via} · pagado con otro correo en esta misma pantalla: se le dice, sin abrir otro ni dar ese cobro por suyo`, { skip: omitir }, async () => {
    const db = preparar({ status: 'succeeded', correo: 'primero@example.com' });
    const r = await continuar(via, db, { abandonaPagoAnterior: true });
    assert.equal(r.status, 409, r.detalle);
    assert.deepEqual([r.json.codigo, r.json.pi], ['pagado-con-otro-correo', undefined], r.detalle);
    assert.match(String(r.json.error), /otro correo/);
    assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    assert.equal(JSON.stringify(r.json).includes('primero@'), false, 'sin decir cuál');
    assert.equal(creados(via), 0);
  });

  // ── P1: dejó la verificación del banco ──
  test(`⚠️ ${via} · dejó el banco a medias y vuelve a continuar: se cancela solo su cobro, vuelve lo que retenía y se abre otro`, { skip: omitir }, async () => {
    const db = preparar({ status: 'requires_action' });
    const r = await continuar(via, db, { abandonaPagoAnterior: true });
    assert.equal(r.status, 200, r.detalle);
    assert.deepEqual(cancelados(), [`/v1/payment_intents/${PI}/cancel`], 'el suyo, una vez');
    assert.equal(parametrosDe(peticiones('POST', /\/cancel$/)[0]).cancellation_reason, 'requested_by_customer');
    assert.equal(creados(via), 1);
    assert.deepEqual([fila(db), fila(db, 'pc-de-otra')], ['CANCELADO', 'ABIERTO']);
    assert.deepEqual(liberadas(db).filter((x, i, a) => a.indexOf(x) === i), [PI], 'solo lo suyo');
    assert.deepEqual([...new Set(db.rpcsLlamadas.filter(x => x.nombre === 'liberar_cupo_matricula_una_vez').map(x => x.args.p_plan_id))], ['plan-suelta']);
    // El cobro se cancela ANTES de abrir el siguiente: nunca dos a la vez.
    const orden = [...peticiones('POST', /./)].map(p => p.ruta);
    assert.ok(orden.indexOf(`/v1/payment_intents/${PI}/cancel`) < orden.indexOf(RUTAS[via].crea));
  });

  test(`⚠️ ${via} · lo aprobó en su banco justo entonces: es su pago, no se abre otro`, { skip: omitir }, async () => {
    const db = preparar({ status: 'requires_action', alCancelar: 'pagado' });
    const r = await continuar(via, db, { abandonaPagoAnterior: true });
    assert.deepEqual([r.status, r.json.codigo, r.json.pi], [409, 'pago-en-curso', PI], r.detalle);
    assert.deepEqual([creados(via), fila(db), liberadas(db)], [0, 'ABIERTO', []]);
  });

  test(`⚠️ ${via} · no se deja cancelar y sigue a medias: ni se abre otro ni se suelta nada`, { skip: omitir }, async () => {
    const db = preparar({ status: 'requires_action', alCancelar: 'nada' });
    const r = await continuar(via, db, { abandonaPagoAnterior: true });
    assert.equal(r.status, 503, r.detalle);
    assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    assert.deepEqual([creados(via), fila(db), liberadas(db)], [0, 'ABIERTO', []]);
  });

  test(`${via} · un secreto que no es el de ese cobro, o el de otra clase: no se cancela nada`, { skip: omitir }, async () => {
    for (const [cobro, mas] of [
      [{ status: 'requires_action' }, { pagoAnterior: `${PI}_secret_inventado` }],
      [{ status: 'requires_action', sesionId: 'ses-otra' }, {}],
    ] as const) {
      const db = preparar(cobro);
      const r = await continuar(via, db, { abandonaPagoAnterior: true, ...mas });
      assert.deepEqual([cancelados(), fila(db), liberadas(db)], [[], 'ABIERTO', []], r.detalle);
    }
  });
}

test('⚠️ tarjeta · dejó el banco a medias y, al volver, la clase se ha llenado: su cobro queda cancelado y lo retenido vuelve', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_action' }, { llena: true });
  const r = await continuar('tarjeta', db, { abandonaPagoAnterior: true });
  // Ahora sí es verdad que no se le ha cobrado nada: Stripe ha confirmado la cancelación.
  assert.deepEqual([r.status, r.json.codigo], [409, 'llena-con-espera'], r.detalle);
  assert.deepEqual([creados('tarjeta'), fila(db), liberadas(db)], [0, 'CANCELADO', [PI]]);
});

test('⚠️ tarjeta · cambió el correo y dejó el banco a medias: se cancela el de antes y la fila de la otra persona sigue igual', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_action', correo: 'primero@example.com' });
  const r = await continuar('tarjeta', db, { abandonaPagoAnterior: true });
  assert.equal(r.status, 200, r.detalle);
  assert.deepEqual([fila(db), fila(db, 'pc-de-otra'), creados('tarjeta')], ['CANCELADO', 'ABIERTO', 1]);
});

test('tarjeta · reintentar SIN haber cancelado (o una pantalla antigua): el mismo cobro a medias, sin tocarlo', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_action' });
  const r = await continuar('tarjeta', db);
  assert.deepEqual([r.status, r.json.codigo], [409, 'pago-a-medias'], r.detalle);
  assert.deepEqual([creados('tarjeta'), cancelados(), fila(db)], [0, [], 'ABIERTO']);
});

test('tarjeta · sin el secreto de ese cobro (recargó la página) pedir que se abandone no cancela nada', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_action' });
  const r = await continuar('tarjeta', db, { pagoAnterior: undefined, abandonaPagoAnterior: true });
  assert.deepEqual([r.status, r.json.codigo], [409, 'pago-a-medias'], r.detalle);
  assert.deepEqual([creados('tarjeta'), cancelados(), fila(db)], [0, [], 'ABIERTO']);
});

test('tarjeta · el cobro de su pantalla está devuelto entero: puede volver a pagar la clase', { skip: omitir }, async () => {
  const db = preparar({ status: 'succeeded', cargo: { refunded: true, amount: 1500 } }, { filaDe: null });
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/refunds' ? { ...j, data: [{ id: 're_1', object: 'refund', status: 'succeeded', amount: 1500 }] } : undefined));
  const r = await continuar('tarjeta', db);
  assert.equal(r.status, 200, r.detalle);
  assert.deepEqual([creados('tarjeta'), cancelados()], [1, []]);
});

test('⚠️ tarjeta · con la devolución todavía en marcha: ni «ya has pagado» ni otro cobro', { skip: omitir }, async () => {
  const db = preparar({ status: 'succeeded', cargo: { refunded: true, amount: 1500 } }, { filaDe: null });
  retocar((p, j) => (p.metodo === 'GET' && p.ruta === '/v1/refunds' ? { ...j, data: [{ id: 're_1', object: 'refund', status: 'pending', amount: 1500 }] } : undefined));
  const r = await continuar('tarjeta', db);
  assert.equal(r.status, 503, r.detalle);
  assert.doesNotMatch(String(r.json.error), NO_COBRADO);
  assert.equal(creados('tarjeta'), 0);
});

// ── La socia, con su sesión (la app): el pago es suyo por quién es, aunque la hoja ya no lo recuerde ──
const SOCIA = 'soc-pantalla';
function prepararSocia(cobro: Cobro): BaseMemoria {
  const db = preparar(cobro, { filaDe: null });
  db.tablas.socios.push({ id: SOCIA, studio_id: STUDIO, auth_user_id: 'usr-pantalla', email: 'socia@example.com', nombre: 'Socia', borrado_en: null });
  const deOtra = db.tablas.pagos_clase[0];
  db.tablas.pagos_clase.push({ ...deOtra, id: FILA, pagador: SOCIA, socio_id: SOCIA, payment_intent_id: PI, referencia_stripe: PI });
  comoAlumna({ userId: 'usr-pantalla', email: 'socia@example.com' });
  return db;
}
const deLaApp = { socioId: SOCIA, socioEmail: undefined, pagoAnterior: undefined };

test('⚠️ socia · dejó el banco a medias, cerró la app y vuelve a pagar: se cancela solo el suyo y se abre otro, sin esperar', { skip: omitir }, async () => {
  const db = prepararSocia({ status: 'requires_action' });
  const r = await continuar('tarjeta', db, { ...deLaApp, abandonaPagoAnterior: true });
  assert.equal(r.status, 200, r.detalle);
  assert.deepEqual(cancelados(), [`/v1/payment_intents/${PI}/cancel`]);
  assert.deepEqual([fila(db), fila(db, 'pc-de-otra'), creados('tarjeta')], ['CANCELADO', 'ABIERTO', 1]);
  assert.deepEqual([...new Set(liberadas(db))], [PI]);
});

test('⚠️ socia · lo aprueba justo entonces, o no se deja cancelar: ni otro cobro ni nada soltado', { skip: omitir }, async () => {
  for (const [alCancelar, espera] of [['pagado', [409, 'pago-en-curso', PI]], ['nada', [503, 'error', undefined]]] as const) {
    const db = prepararSocia({ status: 'requires_action', alCancelar });
    const r = await continuar('tarjeta', db, { ...deLaApp, abandonaPagoAnterior: true });
    assert.deepEqual([r.status, r.json.codigo, r.json.pi], espera, r.detalle);
    assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    assert.deepEqual([creados('tarjeta'), fila(db), liberadas(db)], [0, 'ABIERTO', []]);
  }
});

test('socia · retomar el mismo pago (sin decir que lo deja) no lo cancela', { skip: omitir }, async () => {
  const db = prepararSocia({ status: 'requires_action' });
  const r = await continuar('tarjeta', db, deLaApp);
  assert.deepEqual([r.status, r.json.codigo], [409, 'pago-a-medias'], r.detalle);
  assert.deepEqual([creados('tarjeta'), cancelados(), fila(db)], [0, [], 'ABIERTO']);
});
