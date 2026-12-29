import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MENSAJES_PLAZA } from '../reservas/plaza-antes-de-cobrar.ts';
import * as mensajes from './pago-de-clase.ts';
import { MENSAJE_PAGO_SIN_COMPROBAR } from './pago-anterior.ts';
import { MENSAJE_SESION_PREVIA_SIN_COMPROBAR } from './sesion-checkout.ts';

// La puerta del cobro que la pantalla ya había empezado, sin red: Stripe y la base, falsos y con contador. Con las dos
// rutas enteras, en `pago-en-pantalla.integracion.test.ts` (necesita `stripe-mock`).
const { revisarPagoEnPantalla } = await import('./pago-en-pantalla-servidor.ts');
const { cerrarPagoDeClaseAbierto } = await import('./pago-de-clase-servidor.ts');
const { cerrarCompraAnterior } = await import('./compra-plan-abierta-servidor.ts');

type Admin = Parameters<typeof revisarPagoEnPantalla>[0];
type Stripe = Parameters<typeof revisarPagoEnPantalla>[1];
type Fila = Record<string, unknown>;

const PI = 'pi_Mia';
const SECRETO = `${PI}_secret_x`;
const NO_COBRADO = /no (se )?te (hemos|ha) cobrado|ning[uú]n cargo/i;
const cuerpo = (mas: Fila = {}): Fila => ({ studioId: 'st', sesionId: 'ses', socioEmail: 'yo@example.com', pagoAnterior: SECRETO, ...mas });

function montar({ status = 'succeeded', leer = null as null | Error, cancelar = null as null | Error, trasFallar = status, metadata = {} as Fila,
  studio = { data: { stripe_account_id: 'acct_1' }, error: null } as { data: unknown; error: unknown }, fila = null as Fila | null } = {}) {
  const c = { cancelados: [] as unknown[][], rpcs: [] as [string, Fila][], tablas: [] as string[] };
  let ahora = status;
  const pi = () => ({
    id: PI, client_secret: SECRETO, status: ahora, created: Math.floor(Date.now() / 1000), latest_charge: null,
    metadata: { origen: 'plan_web_embebido', studioId: 'st', sesionId: 'ses', socioEmail: 'yo@example.com', ...metadata },
  });
  const stripe = {
    paymentIntents: {
      retrieve: async () => { if (leer) throw leer; return pi(); },
      cancel: async (...args: unknown[]) => { c.cancelados.push(args); if (cancelar) { ahora = trasFallar; throw cancelar; } ahora = 'canceled'; return pi(); },
    },
    refunds: { list: async () => ({ data: [] }) },
  } as unknown as Stripe;
  const admin = {
    from: (tabla: string) => {
      c.tablas.push(tabla);
      const r = tabla === 'studios' ? studio : { data: tabla === 'pagos_clase' ? fila : null, error: null };
      const q: unknown = new Proxy({}, { get: (_, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok(r) : k === 'maybeSingle' || k === 'single' ? async () => r : () => q) });
      return q;
    },
    rpc: async (nombre: string, args: Fila) => { c.rpcs.push([nombre, args]); return { data: null, error: null }; },
  } as unknown as Admin;
  return { admin, stripe, c };
}
const stripeDice = (code: string) => Object.assign(new Error(code), { type: 'StripeInvalidRequestError', code, statusCode: code === 'resource_missing' ? 404 : 400 });

test('⚠️ no se puede leer el estudio, o Stripe no contesta: 503 sin afirmar que no se ha cobrado, y sin tocar nada', async () => {
  for (const m of [montar({ studio: { data: null, error: { message: 'x' } } }), montar({ leer: new Error('sin red') })]) {
    const r = await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo({ abandonaPagoAnterior: true }));
    assert.equal(r?.status, 503);
    assert.doesNotMatch(r!.cuerpo.error, NO_COBRADO);
    assert.deepEqual([m.c.cancelados, m.c.rpcs], [[], []]);
  }
});

test('sin cobro en pantalla, sin clase, o con uno que no existe en esa cuenta: la ruta sigue como siempre', async () => {
  for (const mas of [{ pagoAnterior: undefined }, { pagoAnterior: 42 }, { pagoAnterior: 'cualquier cosa' }, { sesionId: undefined }]) {
    const m = montar();
    assert.equal(await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo(mas)), null);
    assert.deepEqual(m.c.tablas, [], 'ni una lectura de más');
  }
  const m = montar({ leer: stripeDice('resource_missing') });
  assert.equal(await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo()), null);
});

test('el cobro es de otro estudio, de otra clase o de otra cosa: ni se cuenta ni se cancela', async () => {
  for (const metadata of [{ studioId: 'otro' }, { sesionId: 'otra' }, { origen: 'recibo' }]) {
    for (const status of ['succeeded', 'requires_action']) {
      const m = montar({ status, metadata });
      assert.equal(await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo({ abandonaPagoAnterior: true })), null);
      assert.deepEqual([m.c.cancelados, m.c.rpcs], [[], []]);
    }
  }
});

test('un correo que no es texto no rompe la puerta', async () => {
  const m = montar();
  assert.equal((await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo({ socioEmail: 7 })))?.cuerpo.codigo, 'pago-en-curso');
});

test('⚠️ deja el banco a medias y su fila ya no está abierta: vuelve lo que retenía ESE cobro, y sin clave que repita un fallo 24 h', async () => {
  const m = montar({ status: 'requires_action' });
  assert.equal(await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo({ abandonaPagoAnterior: true })), null);
  assert.deepEqual(m.c.cancelados, [[PI, { cancellation_reason: 'requested_by_customer' }, { stripeAccount: 'acct_1' }]]);
  assert.deepEqual(m.c.rpcs.filter(([n]) => n === 'liberar_plaza_etapa_por_ref').map(([, a]) => a.p_ref), [PI]);
});

test('⚠️ solo `true` abandona: cualquier otra cosa deja el pago a medias como estaba', async () => {
  for (const abandonaPagoAnterior of [undefined, false, 'true', 1]) {
    const m = montar({ status: 'requires_action' });
    assert.equal(await revisarPagoEnPantalla(m.admin, m.stripe, cuerpo({ abandonaPagoAnterior })), null);
    assert.deepEqual([m.c.cancelados, m.c.rpcs], [[], []]);
  }
});

test('⚠️ un cobro que no se deja cancelar y sigue a medias en el banco no está «pagado»: no se sabe, y no se suelta nada', async () => {
  for (const [trasFallar, espera] of [['requires_action', 'no-se-sabe'], ['succeeded', 'pagado'], ['processing', 'pagado']] as const) {
    const fila = { id: 'pc-1', estado: 'ABIERTO', payment_intent_id: PI, creado_en: new Date().toISOString() };
    const m = montar({ status: 'requires_action', cancelar: stripeDice('payment_intent_unexpected_state'), trasFallar, fila });
    assert.equal(await cerrarPagoDeClaseAbierto(m.admin, m.stripe, 'acct_1', 'st', 'pc-1'), espera);
    assert.deepEqual(m.c.rpcs, []);
    const p = montar({ status: 'requires_action', cancelar: stripeDice('payment_intent_unexpected_state'), trasFallar });
    assert.equal(await cerrarCompraAnterior(p.admin, p.stripe, 'acct_1', 'st', { id: 'c', payment_intent_id: PI } as never, { id: PI } as never), espera);
    assert.deepEqual([p.c.rpcs, p.c.tablas], [[], []]);
  }
});

test('⚠️ de un pago anterior sin comprobar, ningún texto afirma que no se haya cobrado', () => {
  for (const [k, t] of [...Object.entries(mensajes).filter(([k]) => /SIN_COMPROBAR|SIN_CERRAR|OTRO_CORREO|EN_CURSO/.test(k) && k.startsWith('MENSAJE')),
    ['pago-anterior', MENSAJE_PAGO_SIN_COMPROBAR], ['sesion-previa', MENSAJE_SESION_PREVIA_SIN_COMPROBAR]] as [string, string][]) {
    assert.doesNotMatch(t, NO_COBRADO, k);
  }
  // Lo que puede provocar su propia reserva ya pagada (recargó tras perder la respuesta) habla solo de este intento.
  for (const k of ['llena-con-espera', 'aforo-lleno', 'ya-reservada', 'ya-cubierta', 'necesita-entrar', 'spot-ocupado', 'error'] as const) {
    assert.match(MENSAJES_PLAZA[k], /en este intento no te hemos cobrado nada/i, k);
  }
});

test('las dos rutas miran el cobro de la pantalla antes de cualquier otro no, y cobran después', () => {
  for (const [ruta, propias] of [['app/api/public/checkout-embebido/route.ts', ['prepararPagoDeClase(admin', 'stripe.paymentIntents.create(']], ['app/api/stripe/checkout/route.ts', ['stripe.checkout.sessions.create(']]] as const) {
    const f = readFileSync(ruta, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const i = f.indexOf('revisarPagoEnPantalla(admin, stripe, body)');
    assert.ok(i > f.indexOf('enforceRateLimit('), `${ruta}: detrás del límite de peticiones`);
    for (const d of ['bloqueoPorModoPrueba(admin', 'paginaCerradaParaPeticion(req', 'rechazoCompraPrueba(admin', 'comprobarPlazaAntesDeCobrar(admin', 'reservarMatricula(', ...propias]) {
      assert.ok(f.indexOf(d) > i, `${ruta}: «${d}» va después`);
    }
  }
});

test('⚠️ checkout-embebido: todo «no se sabe» va con código, que es lo que hace que la app enseñe su texto y no el genérico', () => {
  const lineas = ['app/api/public/checkout-embebido/route.ts', 'lib/billing/cuota-un-solo-cobro-servidor.ts', 'lib/billing/cuota-un-solo-cobro.ts']
    .flatMap((r) => readFileSync(r, 'utf8').split('\n').filter((l) => /503/.test(l) && /error: [^}]*SIN_(COMPROBAR|CONFIRMAR)/.test(l)));
  assert.ok(lineas.length >= 7, `se esperaban al menos 7, hay ${lineas.length}`);
  for (const l of lineas) assert.match(l, /codigo: 'error'/, l.trim());
});

test('/reservar: solo «Continuar» y Bizum dejan el pago a medias; el reintento sobre el mismo cobro, no', () => {
  const f = readFileSync('app/reservar/[slug]/page.tsx', 'utf8');
  const cuerpoDe = (nombre: string) => { const i = f.indexOf(`async function ${nombre}(`); assert.ok(i > 0, nombre); return f.slice(i, f.indexOf('\n  }\n', i)); };
  assert.match(cuerpoDe('handleDatosContinuar'), /pedirCobroDeLaClase\(datosPlan, studio\.id, correo, true\);\s*if \(await siYaEstabaPagado\(data\)\) return;/);
  assert.match(cuerpoDe('antesDeReintentarPago'), /pedirCobroDeLaClase\(datosPlan, studio\.id, correoDelCobro\.current \|\| loginForm\.email\.trim\(\)\);/);
  assert.match(cuerpoDe('handleBizumSinLogin'), /pagoAnterior: datosClientSecret, abandonaPagoAnterior: true/);
  assert.match(cuerpoDe('handleBizumSinLogin'), /if \(await siYaEstabaPagado\(data\)\) return;/);
});
