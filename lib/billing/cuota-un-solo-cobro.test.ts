import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cerrarCobrosAnterioresDeCuota, respuestaBonoYaPagado, TECHO_SESIONES_DE_CUOTA, DIAS_BONO_SIN_ENTREGAR, MENSAJE_BONO_ATASCADO,
  bonoExigeCorreo,
  type CobroPagado, type CobrosDeApp, type SesionDeCuota, type SesionesStripe,
} from './cuota-un-solo-cobro.ts';
import { falloDeEntregaPersistente, idsDe } from './entregar-plan-comprado.ts';

const AHORA = Date.parse('2026-12-24T10:00:30Z');
const META = { studioId: 'st', planId: 'cuota', cuota: '1' };
const EMAIL = 'persona@example.com';

function sesion(id: string, o: Partial<SesionDeCuota> = {}): SesionDeCuota {
  return { id: `cs_test_${id.padEnd(20, '0')}`, customer_email: EMAIL, metadata: META, payment_status: 'unpaid', ...o };
}

type Fila = Record<string, unknown>;

/** Lo justo de supabase-js: filtros de igualdad, `in`, correo sin comodines y lectura de una fila. */
function baseFalsa(tablas: Record<string, Fila[]>, rota?: string) {
  return {
    from(tabla: string) {
      let filas = tablas[tabla] ?? [];
      const error = tabla === rota ? { code: 'XX000' } : null;
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filas = filas.filter((f) => f[c] === v); return q; },
        is: (c: string, v: unknown) => { filas = filas.filter((f) => (f[c] ?? null) === v); return q; },
        in: (c: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(f[c])); return q; },
        ilike: (c: string, v: string) => { filas = filas.filter((f) => String(f[c]).toLowerCase() === v.replace(/\\/g, '')); return q; },
        gte: (c: string, v: string) => { filas = filas.filter((f) => String(f[c]) >= v); return q; },
        limit: () => q,
        maybeSingle: async () => ({ data: filas[0] ?? null, error }),
        then: (ok: (r: unknown) => unknown) => ok({ data: error ? null : filas, error }),
      };
      return q;
    },
  } as never;
}

const SIN_APP: CobrosDeApp = {
  leer: async () => { throw new Error('no había cobros de la app'); },
  cerrar: async () => { throw new Error('no había cobros de la app'); },
};

function montar({ abiertas = [] as SesionDeCuota[], completas = [] as SesionDeCuota[], entregadas = [] as SesionDeCuota[], fallaExpirar = false, estadoAlFallar = 'open' } = {}) {
  const caducadas: string[] = [];
  const stripe: SesionesStripe = {
    async *list(params) { yield* params.status === 'open' ? abiertas : completas; },
    expire: async (id) => { if (fallaExpirar) throw new Error('This Session is not open'); caducadas.push(id); return {}; },
    retrieve: async (id) => ({ id, status: estadoAlFallar }),
  };
  const admin = baseFalsa({ recibos: entregadas.map((s) => ({ id: idsDe(s.id).reciboId, studio_id: 'st' })) });
  const llamar = (p: Partial<{ socioId: string | null; emailVerificado: string | null; cobroActual: string | null; planId: string; soloEstePlan: boolean; alEncontrarPagado: (c: CobroPagado) => void }> = {}) =>
    cerrarCobrosAnterioresDeCuota(stripe, admin, {
      cuenta: 'acct', studioId: 'st', planId: 'cuota', socioId: null, emailVerificado: EMAIL, app: SIN_APP, cobroActual: 'cs_test_nueva', ahoraMs: AHORA, ...p,
    });
  return { llamar, caducadas };
}

// ── Los dos canales a la vez (app = PaymentIntent, web = sesión de Checkout) ──

const PI = 'pi_app000000000000000000';
const compra = (o: Fila = {}): Fila => ({ id: 'cpa-1', studio_id: 'st', socio_id: 'so-1', plan_id: 'cuota', estado: 'ABIERTA', payment_intent_id: PI, ...o });

function dosCanales(o: {
  compras?: Fila[]; clases?: Fila[]; recibos?: Fila[]; status?: string; reembolsado?: boolean; rota?: string;
  alCerrar?: 'cerrado' | 'pagado' | 'no-se-sabe'; abiertas?: SesionDeCuota[]; alLeer?: { code: string };
} = {}) {
  const caducadas: string[] = [];
  const cerrados: string[] = [];
  const vivas = new Set((o.abiertas ?? []).map((s) => s.id));
  let estadoPi = o.status ?? 'requires_payment_method';
  const stripe: SesionesStripe = {
    async *list(params) { if (params.status === 'open') yield* (o.abiertas ?? []).filter((s) => vivas.has(s.id)); },
    expire: async (id) => { vivas.delete(id); caducadas.push(id); return {}; },
    retrieve: async (id) => ({ id, status: 'open' }),
  };
  const app: CobrosDeApp = {
    leer: async () => {
      if (o.alLeer) throw Object.assign(new Error('Stripe'), o.alLeer);
      return { status: estadoPi, reembolsado: o.reembolsado === true };
    },
    cerrar: async (canal, filaId, pi) => {
      cerrados.push(`${canal}:${filaId}:${pi}`);
      if ((o.alCerrar ?? 'cerrado') === 'cerrado') estadoPi = 'canceled';
      return o.alCerrar ?? 'cerrado';
    },
  };
  const admin = baseFalsa({
    compras_plan_abiertas: o.compras ?? [compra()],
    pagos_clase: o.clases ?? [],
    planes_tarifa: [{ id: 'cuota', studio_id: 'st', tipo: 'MENSUAL' }, { id: 'bono', studio_id: 'st', tipo: 'BONO' }],
    socios: [{ id: 'so-1', studio_id: 'st', email: EMAIL }],
    recibos: o.recibos ?? [],
  }, o.rota);
  const llamar = (p: Partial<{ socioId: string | null; emailVerificado: string | null; cobroActual: string | null; planId: string; soloEstePlan: boolean; alEncontrarPagado: (c: CobroPagado) => void }> = {}) =>
    cerrarCobrosAnterioresDeCuota(stripe, admin, {
      cuenta: 'acct', studioId: 'st', planId: 'cuota', socioId: 'so-1', emailVerificado: EMAIL, app, cobroActual: 'cs_test_web', ahoraMs: AHORA, ...p,
    });
  return { llamar, caducadas, cerrados, vivas, estadoPi: () => estadoPi };
}

test('la web no entrega su pago sin cerrar antes el que la app dejó abierto', async () => {
  const c = dosCanales();
  assert.equal(await c.llamar({ cobroActual: null }), 'libre');
  assert.deepEqual(c.cerrados, [], 'antes de crear el suyo no se cierra nada');
  assert.equal(await c.llamar(), 'libre');
  assert.deepEqual(c.cerrados, [`compra:cpa-1:${PI}`]);
});

test('también el de «pagar y reservar» de la app, y el de quien compra sin entrar con el correo de su ficha', async () => {
  const c = dosCanales({ compras: [], clases: [{ id: 'pc-1', studio_id: 'st', socio_id: 'so-1', plan_id: 'cuota', estado: 'ABIERTO', payment_intent_id: PI, referencia_stripe: PI }] });
  assert.equal(await c.llamar({ socioId: null }), 'libre');
  assert.deepEqual(c.cerrados, [`clase:pc-1:${PI}`]);
});

test('webhook tardío entre canales: pagado en la app y sin entregar no deja pagar en la web', async () => {
  for (const status of ['succeeded', 'processing']) {
    assert.equal(await dosCanales({ status }).llamar({ cobroActual: null }), 'ya-pagada');
    assert.equal(await dosCanales({ status }).llamar(), 'ya-pagada');
  }
  const entregada = dosCanales({ status: 'succeeded', recibos: [{ id: idsDe(PI).reciboId, studio_id: 'st' }] });
  assert.equal(await entregada.llamar(), 'libre');
  assert.equal(await dosCanales({ status: 'succeeded', reembolsado: true }).llamar(), 'libre');
});

test('si el de la app se paga mientras se cierra, o no se puede saber, no se entrega el nuevo', async () => {
  assert.equal(await dosCanales({ alCerrar: 'pagado' }).llamar(), 'ya-pagada');
  assert.equal(await dosCanales({ alCerrar: 'no-se-sabe' }).llamar(), 'no-se-sabe');
  assert.equal(await dosCanales({ rota: 'compras_plan_abiertas' }).llamar(), 'no-se-sabe');
});

test('no se toca el cobro de un bono, el suyo propio ni las filas que ya salen como sesión', async () => {
  const bono = dosCanales({ compras: [compra({ plan_id: 'bono' })] });
  assert.equal(await bono.llamar(), 'libre');
  const propio = dosCanales();
  assert.equal(await propio.llamar({ cobroActual: PI }), 'libre');
  const hospedada = dosCanales({ compras: [], clases: [{ id: 'pc-2', studio_id: 'st', socio_id: 'so-1', plan_id: 'cuota', estado: 'ABIERTO', payment_intent_id: PI, referencia_stripe: 'cs_test_x' }] });
  assert.equal(await hospedada.llamar(), 'libre');
  for (const c of [bono, propio, hospedada]) assert.deepEqual(c.cerrados, []);
});

test('la app cierra las sesiones de la web: con su ficha y las que abrió sin entrar con su correo', async () => {
  const conFicha = sesion('conficha', { metadata: { ...META, socioId: 'so-1' } });
  const sinEntrar = sesion('sinentrar');
  const ajena = sesion('ajena', { customer_email: 'otra@example.com' });
  const c = dosCanales({ abiertas: [conFicha, sinEntrar, ajena] });
  assert.equal(await c.llamar({ cobroActual: PI }), 'libre');
  assert.deepEqual(c.caducadas, [conFicha.id, sinEntrar.id]);
});

test('en cualquier orden, quien mira el último cierra el del otro', async () => {
  const web = sesion('web', { metadata: { ...META, socioId: 'so-1' } });
  // La web mira antes de que la app haya anotado el suyo: no ve nada. La app, ya anotado, cierra la sesión.
  const a = dosCanales({ compras: [], abiertas: [web] });
  assert.equal(await a.llamar({ cobroActual: web.id }), 'libre');
  assert.ok(a.vivas.has(web.id));
  assert.equal(await a.llamar({ cobroActual: PI }), 'libre');
  assert.ok(!a.vivas.has(web.id));
  // Al revés: la app mira antes de que exista la sesión. La web, ya creada, cierra el PaymentIntent.
  const b = dosCanales();
  assert.equal(await b.llamar({ cobroActual: PI }), 'libre');
  assert.deepEqual(b.cerrados, []);
  assert.equal(await b.llamar({ cobroActual: web.id }), 'libre');
  assert.deepEqual(b.cerrados, [`compra:cpa-1:${PI}`]);
});

test('un cobro antiguo de otra cuenta de Stripe no bloquea; otro fallo al leerlo, sí', async () => {
  assert.equal(await dosCanales({ alLeer: { code: 'resource_missing' } }).llamar(), 'libre');
  assert.equal(await dosCanales({ alLeer: { code: 'api_connection_error' } }).llamar(), 'no-se-sabe');
  // Entregado: ni se pregunta a Stripe.
  const entregada = dosCanales({ alLeer: { code: 'api_connection_error' }, recibos: [{ id: idsDe(PI).reciboId, studio_id: 'st' }] });
  assert.equal(await entregada.llamar(), 'libre');
});

test('creada la nueva, se caducan todas las demás de cuota de esa persona y solo queda esa', async () => {
  const otras = [sesion('vieja'), sesion('otrocodigo'), sesion('otracuota', { metadata: { ...META, planId: 'cuota-2' } }), sesion('antesdemarcar', { metadata: { studioId: 'st', planId: 'cuota' } })];
  const nueva = sesion('nueva');
  const { llamar, caducadas } = montar({ abiertas: [...otras, nueva] });
  assert.equal(await llamar({ cobroActual: nueva.id }), 'libre');
  assert.deepEqual(caducadas, otras.map((s) => s.id));
});

test('antes de crearla no se caduca nada', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('vieja')] });
  assert.equal(await llamar({ cobroActual: null }), 'libre');
  assert.deepEqual(caducadas, []);
});

test('no se toca el pago de otra persona, de un bono, de otro estudio ni el de un recibo', async () => {
  const ajenas = [
    sesion('otra', { customer_email: 'otra@example.com' }),
    sesion('bono', { metadata: { studioId: 'st', planId: 'bono' } }),
    sesion('otroest', { metadata: { ...META, studioId: 'st2' } }),
    sesion('recibo', { metadata: { ...META, reciboId: 'r1' } }),
    sesion('ficha', { metadata: { ...META, socioId: 'so-1' } }),
  ];
  const invitada = montar({ abiertas: ajenas });
  assert.equal(await invitada.llamar(), 'libre');
  assert.deepEqual(invitada.caducadas, []);
  // Con ficha manda la ficha, no el correo que escriba el navegador.
  const alumna = montar({ abiertas: [...ajenas, sesion('suya', { customer_email: 'x@example.com', metadata: { ...META, socioId: 'so-2' } })] });
  assert.equal(await alumna.llamar({ socioId: 'so-2', emailVerificado: null }), 'libre');
  assert.equal(alumna.caducadas.length, 1);
});

test('webhook tardío: pagada y sin entregar no deja abrir otro cobro; ya entregada, decide la regla de sus cuotas', async () => {
  const pagada = sesion('pagada', { payment_status: 'paid' });
  assert.equal(await montar({ completas: [pagada] }).llamar({ cobroActual: null }), 'ya-pagada');
  assert.equal(await montar({ completas: [pagada] }).llamar(), 'ya-pagada');
  assert.equal(await montar({ completas: [pagada], entregadas: [pagada] }).llamar(), 'libre');
});

test('si una anterior puede seguir pagable no se entrega otra; si ya estaba caducada, sí', async () => {
  assert.equal(await montar({ abiertas: [sesion('x')], fallaExpirar: true }).llamar(), 'no-se-sabe');
  assert.equal(await montar({ abiertas: [sesion('x')], fallaExpirar: true, estadoAlFallar: 'expired' }).llamar(), 'libre');
});

test('muchos pagos en la cuenta no cortan la venta de cuotas, y la pestaña reciente se sigue caducando', async () => {
  const reciente = sesion('reciente');
  const muchas = Array.from({ length: TECHO_SESIONES_DE_CUOTA + 50 }, (_, i) => sesion(`bono${i}`, { metadata: { studioId: 'st', planId: 'bono' } }));
  const { llamar, caducadas } = montar({ abiertas: [reciente, ...muchas] });
  assert.equal(await llamar(), 'libre');
  assert.deepEqual(caducadas, [reciente.id]);
});

test('sin identidad demostrada no se mira ni se caduca nada', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('x')] });
  assert.equal(await llamar({ emailVerificado: null }), 'libre');
  assert.deepEqual(caducadas, []);
});

test('un fallo de entrega solo se avisa cuando lleva horas sin arreglarse', () => {
  const hace = (h: number) => AHORA / 1000 - h * 3600;
  assert.equal(falloDeEntregaPersistente(hace(1), AHORA), false);
  assert.equal(falloDeEntregaPersistente(hace(7), AHORA), true);
  assert.equal(falloDeEntregaPersistente(undefined, AHORA), false);
});

test('la ruta mira lo ya pagado antes de reservar, y caduca las demás antes de devolver la URL', () => {
  const ruta = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8');
  const antes = ruta.indexOf('await otrosCobrosDeCuota(null)');
  assert.ok(antes > 0);
  assert.ok(antes < ruta.indexOf("metadata.cupoMatriculaReservado = '1'"));
  assert.ok(antes < ruta.indexOf('await reservarPlazaEtapa('));
  const despues = ruta.indexOf('await otrosCobrosDeCuota(session.id)');
  assert.ok(despues > ruta.indexOf('await crearSesion(claveSesion)'));
  assert.ok(despues < ruta.lastIndexOf('return responderSesion(session);'));
});

test('la app no da ningún client_secret de cuota sin mirar los dos canales', () => {
  const ruta = readFileSync(new URL('../../app/api/public/checkout-embebido/route.ts', import.meta.url), 'utf8');
  const antes = ruta.indexOf('await otrosCobrosDeCuota(null)');
  assert.ok(antes > 0);
  assert.ok(antes < ruta.indexOf('await prepararPagoDeClase('));
  assert.ok(antes < ruta.indexOf('await prepararCompraDePlan('));
  for (const [cobro, secreto] of [['r.pi.id', 'clientSecret: r.pi.client_secret'], ['paymentIntent.id', 'clientSecret: paymentIntent.client_secret']]) {
    const mira = ruta.indexOf(`await descartarSiHayOtroCobroDeCuota(${cobro}`);
    assert.ok(mira > 0 && mira < ruta.indexOf(secreto), secreto);
  }
  assert.equal(ruta.split('clientSecret: ').length - 1, 2, 'un punto nuevo que dé client_secret tiene que pasar por la guarda');
});

test('las dos rutas vuelven a mirar sus cuotas después de cerrar lo demás (webhook entre medias)', () => {
  const web = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8');
  assert.ok(web.indexOf('await volverAMirarSusCuotas?.()') > web.indexOf('await otrosCobrosDeCuota(session.id)'));
  const app = readFileSync(new URL('../../app/api/public/checkout-embebido/route.ts', import.meta.url), 'utf8');
  assert.ok(app.indexOf("previo === 'libre' && esCobroDeCuota ? await cobroCuotaOnline(admin, entradaCuota)") > app.indexOf('await otrosCobrosDeCuota(piId)'));
});

// ── Bono con ficha: un solo cobro pagable de ESE bono entre la app y la web ──

const BONO = { planId: 'bono', soloEstePlan: true, socioId: 'so-1' } as const;
const deBono = (id: string, o: Partial<SesionDeCuota> = {}) => sesion(id, { metadata: { studioId: 'st', planId: 'bono', socioId: 'so-1' }, ...o });
const bonoApp = (o: Fila = {}) => compra({ id: 'cpa-b', plan_id: 'bono', payment_intent_id: 'pi_bono000000000000000000', ...o });

test('bono: la app cierra la sesión web abierta del mismo bono', async () => {
  const m = dosCanales({ compras: [], abiertas: [deBono('web')] });
  assert.equal(await m.llamar({ ...BONO, cobroActual: PI }), 'libre');
  assert.deepEqual(m.caducadas, [deBono('web').id]);
});

test('bono: la web cierra el cobro que la app dejó abierto', async () => {
  const m = dosCanales({ compras: [bonoApp()] });
  assert.equal(await m.llamar({ ...BONO }), 'libre');
  assert.deepEqual(m.cerrados, ['compra:cpa-b:pi_bono000000000000000000']);
});

test('bono: no toca otro bono ni una cuota, aunque sean de la misma persona', async () => {
  const otraSesion = deBono('otro', { metadata: { studioId: 'st', planId: 'otro-bono', socioId: 'so-1' } });
  const cuota = sesion('cuota', { metadata: { ...META, socioId: 'so-1' } });
  const m = dosCanales({ compras: [compra(), bonoApp({ id: 'cpa-o', plan_id: 'otro-bono' })], abiertas: [otraSesion, cuota] });
  assert.equal(await m.llamar({ ...BONO }), 'libre');
  assert.deepEqual(m.caducadas, []);
  assert.deepEqual(m.cerrados, []);
});

test('bono: pagado en la app y sin entregar no deja abrir otro', async () => {
  const m = dosCanales({ compras: [bonoApp()], status: 'succeeded' });
  assert.equal(await m.llamar({ ...BONO, cobroActual: null }), 'ya-pagada');
});

test('bono: ya entregado, comprar otro igual es legítimo y no se cierra nada', async () => {
  const m = dosCanales({
    compras: [bonoApp()], status: 'succeeded',
    recibos: [{ id: idsDe('pi_bono000000000000000000').reciboId, studio_id: 'st' }],
  });
  assert.equal(await m.llamar({ ...BONO }), 'libre');
  assert.deepEqual(m.cerrados, []);
});

test('bono: pagado en la web y sin entregar no deja abrir otro; antes de crear no se cierra nada', async () => {
  const pagada = montar({ completas: [deBono('paga', { payment_status: 'paid' })] });
  assert.equal(await pagada.llamar({ ...BONO, cobroActual: null }), 'ya-pagada');
  const abierta = montar({ abiertas: [deBono('abierta')] });
  assert.equal(await abierta.llamar({ ...BONO, cobroActual: null }), 'libre');
  assert.deepEqual(abierta.caducadas, []);
});

test('bono: si no se puede saber, o el de la app se paga al cerrarlo, no se entrega otro', async () => {
  const rota = dosCanales({ compras: [bonoApp()], rota: 'compras_plan_abiertas' });
  assert.equal(await rota.llamar({ ...BONO }), 'no-se-sabe');
  const paga = dosCanales({ compras: [bonoApp()], alCerrar: 'pagado' });
  assert.equal(await paga.llamar({ ...BONO }), 'ya-pagada');
});

test('las dos rutas protegen el bono solo con identidad demostrada, y la app no mira reglas de cuota para un bono', () => {
  const web = readFileSync('app/api/stripe/checkout/route.ts', 'utf8');
  assert.match(web, /const esCobroDeBono = !body\.reciboId && !!body\.planId && !!\(socioId \|\| emailConfirmadoDeCuota\) && tipoPlanCobrado === 'BONO';/);
  assert.match(web, /soloEstePlan: esCobroDeBono,/);
  const app = readFileSync('app/api/public/checkout-embebido/route.ts', 'utf8');
  assert.match(app, /const bonoIdentificado = plan\.tipo === 'BONO' && !!\(socioId \|\| \(emailDeSesion && emailDeSesion === socioEmail\)\);/);
  assert.match(app, /const esCobroDeBono = bonoIdentificado;/);
  assert.match(app, /previo === 'libre' && esCobroDeCuota \? await cobroCuotaOnline/);
  assert.match(app, /if \(esCobroDeCuota\) \{\n    const previo = await otrosCobrosDeCuota\(null\);/, 'el bono deja que hablen antes sus propias comprobaciones');
  assert.match(app, /const previo = !seguir \|\| deLaEspera \? null : await otrosCobrosDeCuota\(piId\);/, 'pero nadie recibe client_secret sin mirar los dos canales');
  // Un correo solo escrito va por su sitio, nunca como verificado.
  assert.match(app, /emailVerificado: identificada \? emailDeSesion : null, correoEscrito: socioEmail,/);
  assert.match(web, /socioId: socioId \?\? fichaDeSuSesion,\n    emailVerificado: emailConfirmadoDeCuota \?\? correoDeSuSesion, cobroActual: sesionActual,/);
});

// ── Bono ya cobrado y sin entregar: se sabe antes de crear nada, sea de la clase o el canal que sea ──

async function loPagado(m: { llamar: (p: object) => Promise<string> }) {
  const encontrados: CobroPagado[] = [];
  const previo = await m.llamar({ ...BONO, cobroActual: null, alEncontrarPagado: (c: CobroPagado) => encontrados.push(c) });
  return { previo, pagado: encontrados[0] ?? null };
}
const filaClase = (sesionId: string): Fila => ({
  id: 'pc-1', studio_id: 'st', socio_id: 'so-1', plan_id: 'bono', sesion_id: sesionId, estado: 'ABIERTO', payment_intent_id: 'pi_clase00000000000000000',
});

test('bono pagado en la app para una clase: mismo intento → confirmar plaza; otra clase → aviso, sin pi', async () => {
  const m = dosCanales({ compras: [], clases: [filaClase('ses-1')], status: 'succeeded' });
  const { previo, pagado } = await loPagado(m);
  assert.deepEqual([previo, pagado?.canal, pagado?.sesionClaseId, pagado?.cobrado], ['ya-pagada', 'clase', 'ses-1', true]);
  assert.deepEqual(m.cerrados, []);
  const mismo = respuestaBonoYaPagado(previo as 'ya-pagada', pagado, 'ses-1');
  assert.deepEqual([mismo?.status, mismo?.cuerpo.codigo, mismo?.cuerpo.pi], [409, 'pago-en-curso', 'pi_clase00000000000000000']);
  for (const otra of ['ses-2', null]) {
    const r = respuestaBonoYaPagado(previo as 'ya-pagada', pagado, otra);
    assert.deepEqual([r?.status, r?.cuerpo.codigo, r?.cuerpo.pi, r?.cuerpo.sinReintento], [409, 'ya-pagado', undefined, true]);
    assert.doesNotMatch(r!.cuerpo.error, /agotad|plaza/i);
  }
});

test('bono pagado en la web para otra clase: se detecta y no se ofrece confirmar con su referencia', async () => {
  const paga = deBono('paga', { payment_status: 'paid', created: AHORA / 1000 - 7200, metadata: { studioId: 'st', planId: 'bono', socioId: 'so-1', sesionId: 'ses-1' } });
  const { previo, pagado } = await loPagado(montar({ completas: [paga] }));
  assert.deepEqual([pagado?.canal, pagado?.sesionClaseId, pagado?.creadoS], ['web', 'ses-1', AHORA / 1000 - 7200]);
  assert.equal(respuestaBonoYaPagado(previo as 'ya-pagada', pagado, 'ses-1')?.cuerpo.codigo, 'ya-pagado');
});

test('bono procesándose también corta, sin darlo por cobrado; entregado o sin pagar, no corta', async () => {
  const enCurso = await loPagado(dosCanales({ compras: [bonoApp()], status: 'processing' }));
  assert.deepEqual([enCurso.previo, enCurso.pagado?.cobrado], ['ya-pagada', false]);
  const entregado = await loPagado(dosCanales({
    compras: [bonoApp()], status: 'succeeded', recibos: [{ id: idsDe('pi_bono000000000000000000').reciboId, studio_id: 'st' }],
  }));
  assert.equal(respuestaBonoYaPagado(entregado.previo as 'libre', entregado.pagado, null), null);
  const abierto = await loPagado(dosCanales({ compras: [bonoApp()] }));
  assert.equal(abierto.previo, 'libre');
});

test('bono de la app sin clase: conserva la respuesta de siempre; desde la web o con clase, aviso de bono', async () => {
  const { previo, pagado } = await loPagado(dosCanales({ compras: [bonoApp()], status: 'succeeded' }));
  assert.equal(respuestaBonoYaPagado(previo as 'ya-pagada', pagado, null, true)?.cuerpo.codigo, 'pago-en-curso');
  assert.equal(respuestaBonoYaPagado(previo as 'ya-pagada', pagado, null)?.cuerpo.codigo, 'ya-pagado');
  assert.equal(respuestaBonoYaPagado(previo as 'ya-pagada', pagado, 'ses-1')?.cuerpo.codigo, 'ya-pagado');
});

test('bono: si Stripe o la base fallan no se vende ni se afirma que esté pagado', async () => {
  const { previo, pagado } = await loPagado(dosCanales({ compras: [bonoApp()], rota: 'recibos' }));
  assert.equal(previo, 'no-se-sabe');
  const r = respuestaBonoYaPagado('no-se-sabe', pagado, null);
  assert.equal(r?.status, 503);
  assert.equal(r?.cuerpo.codigo, 'error');
});

test('las dos rutas miran el bono pagado antes de la plaza, el cupo y el cobro', () => {
  for (const fichero of ['app/api/stripe/checkout/route.ts', 'app/api/public/checkout-embebido/route.ts']) {
    const ruta = readFileSync(fichero, 'utf8');
    const antes = ruta.indexOf('await bonoYaPagadoSinEntregar(admin, stripe');
    assert.ok(antes > 0, fichero);
    for (const despues of ['await comprobarPlazaAntesDeCobrar(', 'await reservarPlazaEtapa(']) {
      assert.ok(antes < ruta.indexOf(despues), `${fichero}: ${despues}`);
    }
  }
  // Solo la web rechaza por el código (la app avisa y sigue): a quien ya pagó no se le habla del código.
  const web = readFileSync('app/api/stripe/checkout/route.ts', 'utf8');
  assert.ok(web.indexOf('await bonoYaPagadoSinEntregar(') < web.indexOf('resolverDescuentoCheckout(codigos'));
  const app = readFileSync('app/api/public/checkout-embebido/route.ts', 'utf8');
  assert.ok(app.indexOf('await bonoYaPagadoSinEntregar(') < app.indexOf('await prepararPagoDeClase('));
});

test('sin ficha, el bono exige el correo confirmado; la clase suelta y la de prueba no', () => {
  const bono = { tipo: 'BONO', sesiones: 10, es_prueba: false };
  assert.equal(bonoExigeCorreo(bono, null), true);
  assert.equal(bonoExigeCorreo(bono, 'ses-1'), true, 'un bono de varias, aunque pague esta clase');
  assert.equal(bonoExigeCorreo({ ...bono, sesiones: 1 }, null), true, 'un bono de una sin clase sigue siendo un bono');
  assert.equal(bonoExigeCorreo({ ...bono, sesiones: 1 }, 'ses-1'), false);
  assert.equal(bonoExigeCorreo({ ...bono, es_prueba: true }, 'ses-1'), false);
  assert.equal(bonoExigeCorreo({ tipo: 'PUNTUAL', sesiones: 1 }, null), false);
});

// ── Bono cobrado en la web hace más de un día y sin entregar ──

const HACE = (dias: number) => Math.floor(AHORA / 1000) - dias * 86_400;
const viejo = (o: Partial<SesionDeCuota> = {}) => sesion('viejo', {
  metadata: { studioId: 'st', planId: 'bono', socioId: 'so-1' }, payment_status: 'paid', created: HACE(3), amount_total: 5000, ...o,
});

async function mirarViejo(o: { s?: SesionDeCuota; recibos?: Fila[]; suscripciones?: Fila[]; rota?: string; cobroActual?: string | null; soloEstePlan?: boolean; correo?: string; socioId?: null; emailVerificado?: string; rechaza?: { correo: string; code: string; param?: string }; devolucion?: 'devuelto' | 'vigente' | 'no-se-sabe' } = {}) {
  const s = o.s ?? viejo();
  const pedidas: unknown[] = [];
  const stripe: SesionesStripe = {
    // Como Stripe: con fecha mínima, y con el filtro por correo si se pide.
    async *list(params) {
      pedidas.push(params);
      if (o.rechaza && params.customer_details?.email === o.rechaza.correo) throw Object.assign(new Error('Stripe'), o.rechaza);
      const suyo = !params.customer_details || params.customer_details.email === s.customer_email;
      if (params.status === 'complete' && s.created! >= params.created.gte && suyo) yield s;
    },
    expire: async () => ({}),
    retrieve: async (id) => ({ id, status: 'open' }),
  };
  const admin = baseFalsa({
    socios: o.socioId === null ? [] : [{ id: 'so-1', studio_id: 'st', email: o.correo ?? EMAIL }], recibos: o.recibos ?? [],
    suscripciones: o.suscripciones ?? [], planes_tarifa: [], compras_plan_abiertas: [], pagos_clase: [],
  }, o.rota);
  const hallados: CobroPagado[] = [];
  const previo = await cerrarCobrosAnterioresDeCuota(stripe, admin, {
    ...(o.devolucion ? { devolucion: async () => o.devolucion! } : {}),
    cuenta: 'acct', studioId: 'st', planId: 'bono', socioId: o.socioId === null ? null : 'so-1', emailVerificado: o.emailVerificado ?? null, app: SIN_APP,
    cobroActual: o.cobroActual ?? null, soloEstePlan: o.soloEstePlan ?? true, ahoraMs: AHORA,
    alEncontrarPagado: (c) => hallados.push(c),
  });
  return { previo, pagado: hallados[0] ?? null, pedidas };
}

test('bono web pagado hace días y sin entregar: no se puede volver a comprar, y el texto no promete entrega', async () => {
  const { previo, pagado, pedidas } = await mirarViejo();
  assert.equal(previo, 'ya-pagada');
  assert.equal(pagado?.atascado, true);
  assert.equal(pagado?.importeCentimos, 5000);
  assert.equal(respuestaBonoYaPagado(previo as 'ya-pagada', pagado, null)?.cuerpo.error, MENSAJE_BONO_ATASCADO);
  assert.deepEqual((pedidas.at(-1) as { customer_details: unknown }).customer_details, { email: EMAIL });
});

test('bono web atascado: lo sueltan la devolución, la entrega, dárselo a mano o que pasen los días', async () => {
  const s = viejo();
  const dado = (fecha_inicio: string, o: Fila = {}) => [{ id: 'su-1', studio_id: 'st', socio_id: 'so-1', plan_id: 'bono', fecha_inicio, ...o }];
  assert.equal((await mirarViejo({ s: viejo({ payment_intent: { latest_charge: { refunded: true } } }) })).previo, 'libre');
  assert.equal((await mirarViejo({ recibos: [{ id: idsDe(s.id).reciboId, studio_id: 'st' }] })).previo, 'libre');
  assert.equal((await mirarViejo({ suscripciones: dado('2026-12-23') })).previo, 'libre');
  assert.equal((await mirarViejo({ s: viejo({ created: HACE(DIAS_BONO_SIN_ENTREGAR + 1) }) })).previo, 'libre');
  assert.equal((await mirarViejo({ suscripciones: dado('2026-12-23', { id: idsDe(s.id).suscripcionId }) })).previo, 'libre');
  // La de otra compra online, un bono anterior al pago o de otro plan no cuentan como entrega.
  assert.equal((await mirarViejo({ suscripciones: dado('2026-12-23', { id: idsDe('cs_test_otra').suscripcionId }) })).previo, 'ya-pagada');
  assert.equal((await mirarViejo({ suscripciones: dado('2026-12-01') })).previo, 'ya-pagada');
  assert.equal((await mirarViejo({ suscripciones: dado('2026-12-23', { plan_id: 'otro' }) })).previo, 'ya-pagada');
});

test('bono web atascado: con el correo de la ficha, sin tocar cuotas ni repetirlo al cerrar', async () => {
  assert.equal((await mirarViejo({ s: viejo({ customer_email: 'ficha@example.com' }), correo: 'Ficha@Example.com' })).previo, 'ya-pagada');
  assert.equal((await mirarViejo({ soloEstePlan: false })).previo, 'libre');
  assert.equal((await mirarViejo({ cobroActual: 'cs_test_nueva' })).previo, 'libre');
  assert.equal((await mirarViejo({ rota: 'suscripciones' })).previo, 'no-se-sabe');
});

test('bono web atascado SIN ficha: el correo confirmado lo encuentra, otro correo no, y entregado no bloquea otro bono', async () => {
  const sinFicha = { metadata: { studioId: 'st', planId: 'bono' }, customer_email: EMAIL };
  const s = viejo(sinFicha);
  const { previo, pagado } = await mirarViejo({ s, socioId: null, emailVerificado: EMAIL });
  assert.equal(previo, 'ya-pagada');
  assert.equal(pagado?.atascado, true);
  assert.equal((await mirarViejo({ s, socioId: null, emailVerificado: 'otra@example.com' })).previo, 'libre');
  // Entregado (tiene su recibo): comprar un segundo bono es legítimo.
  assert.equal((await mirarViejo({ s, socioId: null, emailVerificado: EMAIL, recibos: [{ id: idsDe(s.id).reciboId, studio_id: 'st' }] })).previo, 'libre');
});

test('un correo de ficha que Stripe no admite no impide comprar; otro fallo del listado sigue sin dejar', async () => {
  const mal = 'ana@example.com.';
  const rechaza = { correo: mal, code: 'email_invalid', param: 'customer_details[email]' };
  const s = viejo({ metadata: { studioId: 'st', planId: 'bono' }, customer_email: EMAIL });
  // Sin nada pendiente en el correo bueno: se compra. Con un bono atascado en él: no.
  assert.equal((await mirarViejo({ correo: mal, rechaza, emailVerificado: EMAIL, recibos: [{ id: idsDe(s.id).reciboId, studio_id: 'st' }] })).previo, 'libre');
  assert.equal((await mirarViejo({ correo: mal, rechaza, emailVerificado: EMAIL })).previo, 'ya-pagada');
  // Solo el correo de la ficha, y mal escrito: no hay pago que buscar con él.
  assert.equal((await mirarViejo({ correo: mal, rechaza })).previo, 'libre');
  assert.equal((await mirarViejo({ correo: mal, rechaza: { correo: mal, code: 'rate_limit' } })).previo, 'no-se-sabe');
  assert.equal((await mirarViejo({ correo: mal, rechaza: { correo: mal, code: 'email_invalid', param: 'otro' } })).previo, 'no-se-sabe');
});

test('bono web atascado con el cargo marcado devuelto: solo lo suelta un reembolso completado', async () => {
  const conCargo = (devolucion: 'devuelto' | 'vigente' | 'no-se-sabe') =>
    mirarViejo({ s: viejo({ payment_intent: { id: 'pi_x', latest_charge: { refunded: true } } }), devolucion });
  assert.equal((await conCargo('devuelto')).previo, 'libre');
  assert.equal((await conCargo('no-se-sabe')).previo, 'no-se-sabe');
  assert.equal((await conCargo('vigente')).previo, 'ya-pagada');
});

test('bono web ya entregado con el reembolso en duda: no impide comprar otro', async () => {
  const s = viejo({ payment_intent: { id: 'pi_x', latest_charge: { refunded: true } } });
  const dado = [{ id: 'su-1', studio_id: 'st', socio_id: 'so-1', plan_id: 'bono', fecha_inicio: '2026-12-23' }];
  for (const devolucion of ['no-se-sabe', 'vigente'] as const) {
    assert.equal((await mirarViejo({ s, devolucion, recibos: [{ id: idsDe(s.id).reciboId, studio_id: 'st' }] })).previo, 'libre');
    assert.equal((await mirarViejo({ s, devolucion, suscripciones: dado })).previo, 'libre');
  }
});
