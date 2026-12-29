import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
/** El valor al azar del navegador donde empezó el pago, que sobrevive a recargar la página (lib/billing/intento-de-pago.ts). */
const NAVEGADOR = '5a1c0f4e-0000-4000-8000-00000000000a';
/** Recargó: ya no tiene el secreto del cobro, pero sigue en su navegador. */
const RECARGO = { pagoAnterior: undefined, intentoDePago: NAVEGADOR };
const NO_COBRADO = /no (se )?te (hemos|ha) cobrado|ning[uú]n cargo/i;

interface Cobro { status: string; correo?: string; ilegible?: boolean; cargo?: { refunded: boolean; amount: number }; alCancelar?: 'pagado' | 'nada'; sesionId?: string; ficha?: string }

/** El cobro que dejó en pantalla, con su fila de `pagos_clase`, y lo que queda de sitio en la clase. */
function preparar(cobro: Cobro, clase: { llena?: boolean; filaDe?: string | null } = {}): BaseMemoria {
  reiniciar();
  const correo = cobro.correo ?? CORREO;
  const suClase = cobro.sesionId ?? CLASE;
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
        id: FILA, studio_id: STUDIO, pagador: quienPaga(null, filaDe), socio_id: null, sesion_id: suClase, plan_id: 'plan-suelta', codigo_descuento_id: null, spot_id: null,
        importe_centimos: 1500, matricula_centimos: 0, cupo_matricula: false, estado: 'ABIERTO', payment_intent_id: PI, referencia_stripe: PI, creado_en: hace(2), actualizado_en: hace(2),
      }] : []),
      // Otra persona pagando la misma clase: nadie la toca.
      { id: 'pc-de-otra', studio_id: STUDIO, pagador: quienPaga(null, 'otra@example.com'), socio_id: null, sesion_id: CLASE, plan_id: 'plan-suelta', codigo_descuento_id: null, spot_id: null,
        importe_centimos: 1500, matricula_centimos: 0, cupo_matricula: false, estado: 'ABIERTO', payment_intent_id: 'pi_DeOtraPersona', referencia_stripe: 'pi_DeOtraPersona', creado_en: hace(2), actualizado_en: hace(2) },
    ],
    intenciones_pago_clase: filaDe ? [{
      id: 'ipc-pantalla', studio_id: STUDIO, sesion_id: suClase, identidad: quienPaga(null, filaDe), referencia_stripe: PI, turno: null, turno_en: null, creado_en: hace(2), actualizado_en: hace(2),
    }] : [],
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
      metadata: { origen: 'plan_web_embebido', studioId: STUDIO, planId: 'plan-suelta', sesionId: cobro.sesionId ?? CLASE, socioEmail: correo, cupoMatriculaReservado: '1',
        ...(cobro.ficha ? { socioId: cobro.ficha } : { intento: createHash('sha256').update(`${NAVEGADOR}:${STUDIO}:${suClase}`).digest('hex') }) },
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

for (const via of ['tarjeta', 'Bizum'] as const) {
  test(`${via} · recargó la página con el banco a medias: su navegador demuestra que es suyo; sin decir que lo deja no se toca, y si lo dice se cancela`, { skip: omitir }, async () => {
    const db = preparar({ status: 'requires_action' });
    const r = await continuar(via, db, RECARGO);
    assert.deepEqual([r.status, r.json.codigo], [409, 'pago-a-medias'], r.detalle);
    assert.deepEqual([creados(via), cancelados(), fila(db)], [0, [], 'ABIERTO']);
    const b = await continuar(via, db, { ...RECARGO, abandonaPagoAnterior: true });
    assert.equal(b.status, 200, b.detalle);
    assert.deepEqual([creados(via), cancelados(), fila(db), fila(db, 'pc-de-otra')], [1, [`/v1/payment_intents/${PI}/cancel`], 'CANCELADO', 'ABIERTO']);
  });

  test(`⚠️ P0 · ${via} · solo con el correo y la clase, desde otro navegador: no se cancela nada, no se abre otro y se contesta lo mismo esté como esté`, { skip: omitir }, async () => {
    const respuestas = new Set<string>();
    for (const status of ['requires_payment_method', 'requires_action', 'processing', 'succeeded']) {
      for (const mas of [{}, { abandonaPagoAnterior: true }, { intentoDePago: 'otro-navegador-0001', abandonaPagoAnterior: true }]) {
        const db = preparar({ status });
        const r = await continuar(via, db, { pagoAnterior: undefined, ...mas });
        assert.deepEqual([r.status, r.json.codigo], [409, 'pago-empezado'], r.detalle);
        assert.deepEqual([creados(via), cancelados(), fila(db), liberadas(db)], [0, [], 'ABIERTO', []]);
        respuestas.add(JSON.stringify(r.json));
      }
    }
    assert.equal(respuestas.size, 1);
  });
}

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
  const db = preparar({ ficha: SOCIA, ...cobro }, { filaDe: null });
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

// ─────────────────────────────────────────────────────────────────────────────
// Tarjeta y Bizum: dos canales, un solo cobro vivo de esta persona en esta clase (29-dic-2026).
//
// Con la tarjeta rechazada el cobro sigue PAGABLE en Stripe (`requires_payment_method`), y con el banco a medias se puede
// aprobar desde el móvil. La sesión de Bizum es OTRO cobro: si se crea sin cerrar el primero, se pueden completar los dos.
// ─────────────────────────────────────────────────────────────────────────────
/** Los cobros que quedan pagables a la vez: el de su pantalla (si no se ha cancelado) y los que haya creado esta petición. */
const vivos = (status: string, via: Via) => (cancelados().length || status === 'canceled' ? 0 : 1) + creados(via);
const antesDe = (a: string, b: string) => { const o = peticiones('POST', /./).map(p => p.ruta); return o.indexOf(a) >= 0 && o.indexOf(a) < o.indexOf(b); };

for (const [caso, mas] of [
  ['con su secreto', { abandonaPagoAnterior: true }],
  ['recargó la página (sin secreto)', RECARGO],
] as const) {
  test(`⚠️ P0 · tarjeta rechazada y elige Bizum, ${caso}: el de tarjeta se cierra ANTES; nunca dos pagables`, { skip: omitir }, async () => {
    const db = preparar({ status: 'requires_payment_method' });
    const r = await continuar('Bizum', db, mas);
    assert.equal(r.status, 200, r.detalle);
    assert.equal(vivos('requires_payment_method', 'Bizum'), 1, 'un solo cobro pagable');
    assert.deepEqual(cancelados(), [`/v1/payment_intents/${PI}/cancel`]);
    assert.ok(antesDe(`/v1/payment_intents/${PI}/cancel`, '/v1/checkout/sessions'), 'se cierra antes de abrir el de Bizum');
    assert.deepEqual([fila(db), fila(db, 'pc-de-otra')], ['CANCELADO', 'ABIERTO'], 'solo el suyo');
    assert.deepEqual([...new Set(liberadas(db))], [PI]);
  });
}

test('⚠️ P0 · tarjeta rechazada, cambia el correo y elige Bizum: el secreto demuestra que el primero es suyo, y se cierra', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_payment_method', correo: 'primero@example.com' });
  const r = await continuar('Bizum', db, { abandonaPagoAnterior: true });
  assert.equal(r.status, 200, r.detalle);
  assert.deepEqual([vivos('requires_payment_method', 'Bizum'), fila(db), fila(db, 'pc-de-otra')], [1, 'CANCELADO', 'ABIERTO']);
});

test('⚠️ P0 · al cerrar el de tarjeta resulta que ya se pagó: es su pago, no se abre el de Bizum', { skip: omitir }, async () => {
  for (const mas of [{ abandonaPagoAnterior: true }, RECARGO]) {
    const db = preparar({ status: 'requires_payment_method', alCancelar: 'pagado' });
    const r = await continuar('Bizum', db, mas);
    assert.deepEqual([r.status, r.json.codigo, r.json.pi], [409, 'pago-en-curso', PI], r.detalle);
    assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    assert.deepEqual([creados('Bizum'), fila(db), liberadas(db)], [0, 'ABIERTO', []]);
  }
});

test('⚠️ P0 · Stripe no confirma que el de tarjeta esté cerrado: ni Bizum ni nada soltado', { skip: omitir }, async () => {
  for (const mas of [{ abandonaPagoAnterior: true }, RECARGO]) {
    const db = preparar({ status: 'requires_payment_method', alCancelar: 'nada' });
    const r = await continuar('Bizum', db, mas);
    assert.equal(r.status, 503, r.detalle);
    assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    assert.deepEqual([creados('Bizum'), fila(db), liberadas(db)], [0, 'ABIERTO', []]);
  }
});

test('⚠️ P0 · recargó, el de tarjeta SÍ se cobró y elige Bizum: es su pago', { skip: omitir }, async () => {
  for (const status of ['succeeded', 'processing', 'requires_capture']) {
    const db = preparar({ status });
    const r = await continuar('Bizum', db, RECARGO);
    assert.deepEqual([r.status, r.json.codigo, r.json.pi], [409, 'pago-en-curso', PI], r.detalle);
    assert.deepEqual([creados('Bizum'), cancelados(), fila(db)], [0, [], 'ABIERTO']);
  }
});

test('Bizum · el total ha cambiado: se le enseña antes, y su cobro con tarjeta sigue como estaba', { skip: omitir }, async () => {
  const db = preparar({ status: 'requires_payment_method' });
  const r = await continuar('Bizum', db, { abandonaPagoAnterior: true, totalMostradoCentimos: 1200 });
  assert.deepEqual([r.status, r.json.codigo], [409, 'total-cambiado'], r.detalle);
  assert.deepEqual([creados('Bizum'), cancelados(), fila(db)], [0, [], 'ABIERTO']);
});

// ── Al revés: abrió la página de Bizum, volvió y paga de otra forma ──
// El Bizum se aprueba en el móvil, así que esa página se puede pagar aunque la haya dejado. El id solo lo recibió su pantalla.
const PAGINA = 'cs_test_PantallaBizum';
interface Pagina { status: string; correo?: string; sesionId?: string; alCaducar?: 'pagada' | 'nada'; entregada?: boolean; devuelta?: string; metadata?: Record<string, string> }
function prepararPagina(p: Pagina): BaseMemoria {
  const db = preparar({ status: 'canceled' }, { filaDe: null });
  let status = p.status;
  if (p.entregada) db.tablas.recibos = [{ id: 'rec-web-PantallaBizum', studio_id: STUDIO }];
  retocar((q, j) => {
    if (q.ruta === '/v1/refunds' && q.metodo === 'GET') return { ...j, data: p.devuelta ? [{ id: 're_1', object: 'refund', status: p.devuelta, amount: 1500 }] : [] };
    if (q.ruta !== `/v1/checkout/sessions/${PAGINA}` && q.ruta !== `/v1/checkout/sessions/${PAGINA}/expire`) return undefined;
    if (p.status === 'ilegible') return { __estado: 500, error: { type: 'api_error', message: 'Stripe no contesta' } };
    if (q.ruta.endsWith('/expire')) {
      if (p.alCaducar) {
        if (p.alCaducar === 'pagada') status = 'complete';
        return { __estado: 400, error: { type: 'invalid_request_error', message: 'This Session cannot be expired.' } };
      }
      status = 'expired';
    }
    return {
      ...j, id: PAGINA, status, payment_status: status === 'complete' ? 'paid' : 'unpaid', payment_intent: status === 'complete' ? 'pi_DeLaPagina' : null, amount_total: 1500,
      customer_email: p.correo ?? CORREO, metadata: { studioId: STUDIO, planId: 'plan-suelta', sesionId: p.sesionId ?? CLASE, cupoMatriculaReservado: '1', ...p.metadata },
    };
  });
  return db;
}
const caducadas = () => peticiones('POST', /\/expire$/).map(p => p.ruta);
const vuelve = { pagoAnterior: undefined, paginaDeStripeAnterior: PAGINA };

for (const via of ['tarjeta', 'Bizum'] as const) {
  test(`⚠️ P0 · dejó abierta la página de Bizum y paga con ${via}: aquella se cierra ANTES; nunca dos pagables`, { skip: omitir }, async () => {
    const db = prepararPagina({ status: 'open' });
    const r = await continuar(via, db, vuelve);
    assert.equal(r.status, 200, r.detalle);
    assert.deepEqual([caducadas(), creados(via)], [[`/v1/checkout/sessions/${PAGINA}/expire`], 1]);
    assert.ok(antesDe(`/v1/checkout/sessions/${PAGINA}/expire`, RUTAS[via].crea), 'se cierra antes de abrir el otro');
    assert.deepEqual([fila(db, 'pc-de-otra'), [...new Set(liberadas(db))]], ['ABIERTO', [PAGINA]], 'y vuelve solo lo que retenía');
    assert.deepEqual(db.rpcsLlamadas.filter(x => x.nombre === 'liberar_cupo_matricula_una_vez').map(x => Object.values(x.args).includes(PAGINA)), [true], 'la matrícula gratis, una vez y con su clave');
  });

  test(`⚠️ P0 · el Bizum ya se había aprobado (o se aprueba justo entonces) y paga con ${via}: no se abre otro cobro`, { skip: omitir }, async () => {
    for (const pagina of [{ status: 'complete' }, { status: 'open', alCaducar: 'pagada' }] as const) {
      const db = prepararPagina(pagina);
      const r = await continuar(via, db, vuelve);
      assert.deepEqual([r.status, r.json.codigo], [409, 'ya-pagado'], r.detalle);
      assert.doesNotMatch(String(r.json.error), NO_COBRADO);
      assert.deepEqual([creados(via), liberadas(db)], [0, []]);
    }
  });

  test(`⚠️ P0 · no se sabe cómo quedó la página de Bizum y paga con ${via}: ni se afirma nada ni se abre otro`, { skip: omitir }, async () => {
    for (const pagina of [{ status: 'ilegible' }, { status: 'open', alCaducar: 'nada' }, { status: 'complete', devuelta: 'pending' }] as const) {
      const db = prepararPagina(pagina);
      const r = await continuar(via, db, vuelve);
      assert.equal(r.status, 503, r.detalle);
      assert.doesNotMatch(String(r.json.error), NO_COBRADO);
      assert.deepEqual([creados(via), liberadas(db)], [0, []]);
    }
  });
}

test('⚠️ tarjeta · el Bizum se pagó con otro correo en esta pantalla: se le dice, sin abrir otro', { skip: omitir }, async () => {
  const db = prepararPagina({ status: 'complete', correo: 'primero@example.com' });
  const r = await continuar('tarjeta', db, vuelve);
  assert.deepEqual([r.status, r.json.codigo, creados('tarjeta')], [409, 'pagado-con-otro-correo', 0], r.detalle);
  assert.equal(JSON.stringify(r.json).includes('primero@'), false, 'sin decir cuál');
});

test('tarjeta · la página de Bizum caducó, se devolvió entera o ya está entregada: puede volver a pagar', { skip: omitir }, async () => {
  for (const pagina of [{ status: 'expired' }, { status: 'complete', devuelta: 'succeeded' }, { status: 'complete', entregada: true }]) {
    const db = prepararPagina(pagina);
    const r = await continuar('tarjeta', db, vuelve);
    assert.deepEqual([r.status, creados('tarjeta'), caducadas()], [200, 1, []], r.detalle);
  }
});

test('⚠️ tarjeta · el id de la página de otra clase, otro estudio o un recibo, o algo que no es un id: no se cierra nada', { skip: omitir }, async () => {
  for (const [pagina, mas] of [
    [{ status: 'open', sesionId: 'ses-otra' }, {}], [{ status: 'open', sesionId: '' }, {}], [{ status: 'open', metadata: { studioId: 'studio-otro' } }, {}],
    [{ status: 'open', metadata: { reciboId: 'rec-1' } }, {}], [{ status: 'open' }, { paginaDeStripeAnterior: `${PAGINA}/expire` }],
  ] as const) {
    const db = prepararPagina(pagina);
    const r = await continuar('tarjeta', db, { ...vuelve, ...mas });
    assert.deepEqual([r.status, caducadas()], [200, []], r.detalle);
  }
});

test('Bizum · la pantalla recibe el id de su página, que es con lo que la cierra al volver', { skip: omitir }, async () => {
  const db = prepararPagina({ status: 'expired' });
  const r = await continuar('Bizum', db, { pagoAnterior: undefined });
  assert.match(String(r.json.paginaDeStripe), /^cs_/, r.detalle);
});

// ── Empezó un bono para la lista de espera, se libera una plaza y paga la clase: el bono no puede quedar vivo ──
const PI_ESPERA = 'pi_DelBonoDeEspera';
function prepararEspera(p: { status: string; de?: string; alCancelar?: 'pagado' | 'nada' }): BaseMemoria {
  const db = prepararSocia({ status: 'canceled' });
  const hace = new Date(Date.now() - 2 * 60_000).toISOString();
  db.tablas.pagos_clase = db.tablas.pagos_clase.filter(f => f.id !== FILA);
  db.tablas.recibos = [];
  db.tablas.compras_plan_abiertas = [{
    id: 'cpa-espera', studio_id: STUDIO, pagador: quienPaga(SOCIA, null), socio_id: SOCIA, plan_id: 'plan-bono', codigo_descuento_id: null, importe_centimos: 7000,
    terminos_hash: null, estado: 'ABIERTA', payment_intent_id: PI_ESPERA, creado_en: hace, actualizado_en: hace,
  }];
  let { status } = p;
  retocar((q, j) => {
    if (q.ruta !== `/v1/payment_intents/${PI_ESPERA}` && q.ruta !== `/v1/payment_intents/${PI_ESPERA}/cancel`) return undefined;
    if (q.ruta.endsWith('/cancel')) {
      if (p.alCancelar) {
        if (p.alCancelar === 'pagado') status = 'succeeded';
        return { __estado: 400, error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'You cannot cancel this PaymentIntent.' } };
      }
      status = 'canceled';
    }
    return { ...j, id: PI_ESPERA, status, amount: 7000, latest_charge: null, created: Math.floor(Date.now() / 1000) - 120, metadata: { studioId: STUDIO, planId: 'plan-bono', socioId: SOCIA, esperaDeSesionId: p.de ?? CLASE } };
  });
  return db;
}
const bonoDeEspera = (db: BaseMemoria) => db.tablas.compras_plan_abiertas[0].estado;

for (const via of ['tarjeta', 'Bizum'] as const) {
  test(`⚠️ P0 · dejó a medias el bono de la espera y paga la clase con ${via}: el bono se cierra ANTES; nunca dos pagables`, { skip: omitir }, async () => {
    for (const status of ['requires_payment_method', 'requires_action']) {
      const db = prepararEspera({ status });
      const r = await continuar(via, db, { ...deLaApp, abandonaPagoAnterior: true });
      assert.equal(r.status, 200, r.detalle);
      assert.deepEqual([cancelados(), creados(via), bonoDeEspera(db)], [[`/v1/payment_intents/${PI_ESPERA}/cancel`], 1, 'CERRADA'], r.detalle);
      assert.ok(antesDe(`/v1/payment_intents/${PI_ESPERA}/cancel`, RUTAS[via].crea), 'se cierra antes de abrir el otro');
    }
  });

  test(`⚠️ P0 · el bono de la espera ya está pagado, o no se deja cerrar, y paga la clase con ${via}: no se abre otro cobro`, { skip: omitir }, async () => {
    for (const [p, espera] of [
      [{ status: 'succeeded' }, [409, 'pago-en-curso']], [{ status: 'processing' }, [409, 'pago-en-curso']],
      [{ status: 'requires_action', alCancelar: 'pagado' }, [409, 'pago-en-curso']], [{ status: 'requires_action', alCancelar: 'nada' }, [503, 'error']],
    ] as const) {
      const db = prepararEspera(p);
      const r = await continuar(via, db, { ...deLaApp, abandonaPagoAnterior: true });
      assert.deepEqual([r.status, r.json.codigo ?? 'error', creados(via), bonoDeEspera(db)], [...espera, 0, 'ABIERTA'], r.detalle);
      assert.doesNotMatch(String(r.json.error), NO_COBRADO);
    }
  });
}

test('el bono que empezó para la espera de OTRA clase no se toca al pagar esta', { skip: omitir }, async () => {
  const db = prepararEspera({ status: 'requires_action', de: 'ses-otra' });
  const r = await continuar('tarjeta', db, { ...deLaApp, abandonaPagoAnterior: true });
  assert.deepEqual([r.status, creados('tarjeta'), cancelados(), bonoDeEspera(db)], [200, 1, [], 'ABIERTA'], r.detalle);
});
