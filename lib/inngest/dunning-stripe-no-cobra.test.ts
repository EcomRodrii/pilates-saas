import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import type { AddressInfo } from 'node:net';

// El cobro diario DE VERDAD (`procesarDunningEstudio`, con `cobrarReciboOffSession` y el motor de avisos) cuando Stripe
// no deja cobrar a la cuenta del estudio. Lo simulado es la base (en memoria) y Stripe (un servidor de este ordenador):
// no sale nada, ni cobros ni correos.

type Fila = Record<string, unknown>;
type Arnes = typeof import('../billing/stripe-mock-arnes.ts');
type Resultado = { cobrados: number; omitidos: number; stripeNoDeja: number; stripeSinAcceso: number; stripeNoContesta: number };

const g = globalThis as unknown as { __sentry: { mensaje: string; extra: Fila }[]; __correos: { para: string[]; clave: string; html: string }[]; __resend: 'acepta' | 'rechaza' | 'cuelga' };
g.__sentry = [];
g.__correos = [];
g.__resend = 'acepta';
const SENTRY = `data:text/javascript,${encodeURIComponent(`
  export const captureMessage = (mensaje, o) => { globalThis.__sentry.push({ mensaje, extra: o?.extra ?? {} }); };
  export const captureException = (e) => { globalThis.__sentry.push({ mensaje: 'excepción: ' + e?.message, extra: {} }); };`)}`;
// Resend, de mentira: apunta lo que se le pide y contesta lo que toque. Ningún correo sale de aquí.
const RESEND = `data:text/javascript,${encodeURIComponent(`
  export class Resend { emails = { send: async (c, o) => {
    globalThis.__correos.push({ para: c.to, clave: o.idempotencyKey, html: c.html });
    if (globalThis.__resend === 'cuelga') return new Promise(() => {});
    return globalThis.__resend === 'acepta' ? { data: { id: 'correo-1' }, error: null } : { data: null, error: { name: 'validation_error', message: 'dominio sin verificar' } };
  } }; }`)}`;
const FALSOS: Record<string, string> = { '@sentry/nextjs': SENTRY, resend: RESEND };
registerHooks({ resolve: (e, c, sig) => (FALSOS[e] ? { url: FALSOS[e], shortCircuit: true } : sig(e, c)) });

let cuenta: 'puede' | 'no puede' | 'no contesta' | 'sin acceso' = 'puede';
const stripe = createServer((q, r) => {
  const dar = (estado: number, cuerpo: unknown) => { r.writeHead(estado, { 'content-type': 'application/json' }); r.end(JSON.stringify(cuerpo)); };
  q.resume().on('end', () => {
    if (q.url!.startsWith('/v1/accounts/')) {
      if (cuenta === 'no contesta') return dar(500, { error: { type: 'api_error', message: 'sin servicio' } });
      if (cuenta === 'sin acceso') return dar(403, { error: { type: 'invalid_request_error', code: 'account_invalid', message: 'Application access may have been revoked.' } });
      return dar(200, { id: 'acct_prueba', object: 'account', charges_enabled: cuenta === 'puede' });
    }
    if (q.method === 'POST' && q.url === '/v1/payment_intents') {
      return dar(200, { id: 'pi_prueba', object: 'payment_intent', status: 'succeeded', livemode: false, amount: 6900, amount_received: 6900, currency: 'eur', latest_charge: 'ch_prueba', metadata: {} });
    }
    dar(200, { object: 'list', data: [] });
  });
});

let arnes: Arnes;
let trabajo: { fn: (c: unknown) => Promise<Resultado> };
before(async () => {
  await new Promise<void>(ok => stripe.listen(0, '127.0.0.1', ok));
  process.env.STRIPE_MOCK_PORT = String((stripe.address() as AddressInfo).port);
  delete process.env.CRON_SECRET; // sin él, el motor no intenta entregar push ni correo
  arnes = await import('../billing/stripe-mock-arnes.ts');
  await arnes.arrancarArnes();
  trabajo = (await import('./dunning.ts')).procesarDunningEstudio as never;
});
after(() => { mock.timers.reset(); stripe.close(); });
beforeEach(() => { arnes.reiniciar(); g.__sentry.length = 0; g.__correos.length = 0; g.__resend = 'acepta'; cuenta = 'puede'; delete process.env.RESEND_API_KEY; });

const ESTUDIO = 'studio-arnes';
/** Un estudio con `n` cuotas que tocan hoy, todas con tarjeta guardada. */
function estudioCon(n: number) {
  const cada = <T>(f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
  const db = arnes.baseEnMemoria({
    studios: [{ id: ESTUDIO, slug: 'arnes', nombre: 'Estudio de prueba', stripe_account_id: 'acct_prueba', owner_auth_user_id: 'u-propietaria', email: 'estudio@example.com', suspendido_en: null }],
    planes_tarifa: [{ id: 'cuota', studio_id: ESTUDIO, nombre: 'Cuota', tipo: 'MENSUAL', precio: 69 }],
    socios: cada(i => ({ id: `s${i}`, studio_id: ESTUDIO, nombre: `Cliente ${i}`, email: `s${i}@example.com`, activo: true, borrado_en: null, stripe_customer_id: `cus_${i}`, stripe_payment_method_id: `pm_${i}`, tarjeta_exp_mes: 1, tarjeta_exp_anio: 2030, metodo_pago_preferido: 'TARJETA' })),
    suscripciones: cada(i => ({ id: `c${i}`, studio_id: ESTUDIO, socio_id: `s${i}`, plan_id: 'cuota', estado: 'ACTIVA', fecha_fin: '2027-02-28', planes_tarifa: { tipo: 'MENSUAL' } })),
    recibos: cada(i => ({ id: `r${i}`, studio_id: ESTUDIO, socio_id: `s${i}`, suscripcion_id: `c${i}`, concepto: 'Cuota', importe: 69, estado: 'PENDIENTE', es_renovacion: true, intentos_reintento: 0, proximo_reintento: '2027-03-01T00:00:00Z', fecha_vencimiento: '2027-03-01' })),
  }, {}, { unicos: { notification: ['studio_id', 'dedup_key'] } }); // el índice uq_notification_dedup
  arnes.usarBase(db);
  const avisos = () => ((db.tablas.notification ?? []) as Fila[]).filter(f => f.event_type === 'sistema.stripe_no_cobra');
  const recibos = () => (db.tablas.recibos as Fila[]).map(r => [r.estado, r.intentos_reintento]);
  return { db, avisos, recibos };
}

class Corte extends Error {}

/** La pasada de un día, como la hace Inngest: un paso por invocación, lo guarda como JSON y repite el cuerpo entero. */
async function pasada(dia: string, apis: ('Date' | 'setTimeout')[] = ['Date']) {
  mock.timers.reset();
  mock.timers.enable({ apis, now: Date.parse(`${dia}T08:30:00Z`) });
  const hechos = new Map<string, string>();
  const run = async (id: string, f: () => Promise<unknown>) => {
    if (hechos.has(id)) return JSON.parse(hechos.get(id)!);
    hechos.set(id, JSON.stringify(await f() ?? null));
    throw new Corte();
  };
  let fin: Resultado | undefined;
  while (!fin) {
    assert.ok(hechos.size < 100, 'el trabajo no termina');
    await trabajo.fn({ event: { data: { studioId: ESTUDIO, nowISO: `${dia}T08:30:00.000Z` } }, step: { run, sendEvent: async () => {} } })
      .then(r => { fin = r; }, e => { if (!(e instanceof Corte)) throw e; });
  }
  assert.deepEqual(arnes.fueraDeLocal(), [], 'nada sale de este ordenador');
  return { fin, avisa: hechos.has('aviso-stripe-no-cobra') };
}
const cobrosPedidos = () => arnes.peticiones('POST', '/v1/payment_intents').length;
const deDunning = () => g.__sentry.filter(s => s.mensaje.startsWith('[dunning] Stripe no '));

test('la cuenta puede cobrar: cobra y ni avisa ni gasta un paso de más', async () => {
  const e = estudioCon(1);
  const { fin, avisa } = await pasada('2027-03-03');
  assert.deepEqual([fin.cobrados, fin.omitidos, fin.stripeNoDeja, fin.stripeNoContesta, avisa], [1, 0, 0, 0, false]);
  assert.equal(cobrosPedidos(), 1);
  assert.deepEqual([e.avisos(), deDunning()], [[], []]);
});

test('Stripe dice que no puede: un aviso a la propietaria con cuántos cobros, y ningún intento gastado', async () => {
  cuenta = 'no puede';
  const e = estudioCon(3);
  const { fin } = await pasada('2027-03-03');
  assert.deepEqual([fin.cobrados, fin.omitidos, fin.stripeNoDeja], [0, 3, 3]);
  assert.equal(cobrosPedidos(), 0);
  assert.deepEqual(e.recibos(), [['PENDIENTE', 0], ['PENDIENTE', 0], ['PENDIENTE', 0]]);
  const [aviso, ...mas] = e.avisos();
  assert.equal(mas.length, 0);
  assert.deepEqual([aviso.recipient_role, aviso.recipient_user_id, aviso.priority, aviso.deep_link], ['PROPIETARIO', 'u-propietaria', 'CRITICA', '/configuracion/payments']);
  assert.equal(aviso.body, 'Cobros automáticos sin hacer el 3 de marzo: 3. Entra a ver qué le pasa a tu cuenta de Stripe. Cuando esté resuelto, se cobrará solo a la mañana siguiente.');
  assert.deepEqual(deDunning(), []);
});

test('sigue igual: ni al día siguiente ni el domingo se repite; el lunes, otro', async () => {
  cuenta = 'no puede';
  const e = estudioCon(1);
  const total = [];
  for (const dia of ['2027-03-03', '2027-03-04', '2027-03-07', '2027-03-08']) { await pasada(dia); total.push(e.avisos().length); }
  assert.deepEqual(total, [1, 1, 1, 2]);
});

test('se arregla: se cobra una sola vez en la pasada siguiente, sin otro aviso', async () => {
  cuenta = 'no puede';
  const e = estudioCon(1);
  await pasada('2027-03-03');
  cuenta = 'puede';
  assert.equal((await pasada('2027-03-04')).fin.cobrados, 1);
  await pasada('2027-03-05');
  assert.equal(cobrosPedidos(), 1);
  assert.equal(e.avisos().length, 1);
});

test('Stripe no contesta: al estudio no se le dice nada; nos enteramos nosotros, una vez por pasada', async () => {
  cuenta = 'no contesta';
  const e = estudioCon(3);
  const { fin } = await pasada('2027-03-03');
  assert.deepEqual([fin.omitidos, fin.stripeNoDeja, fin.stripeNoContesta, cobrosPedidos()], [3, 0, 3, 0]);
  assert.deepEqual(e.avisos(), []);
  assert.deepEqual(deDunning(), [{ mensaje: '[dunning] Stripe no contesta por la cuenta del estudio: cobros de hoy sin hacer', extra: { studioId: ESTUDIO, cobros: 3 } }]);
});

test('Stripe no nos da acceso a la cuenta: tampoco se avisa al estudio, pero nos llega como otra cosa que un corte', async () => {
  cuenta = 'sin acceso';
  const e = estudioCon(2);
  const { fin } = await pasada('2027-03-03');
  assert.deepEqual([fin.omitidos, fin.stripeNoDeja, fin.stripeSinAcceso, fin.stripeNoContesta, cobrosPedidos()], [2, 0, 2, 0, 0]);
  assert.deepEqual([e.avisos(), e.recibos()], [[], [['PENDIENTE', 0], ['PENDIENTE', 0]]]);
  assert.deepEqual(deDunning(), [{ mensaje: '[dunning] Stripe no nos da acceso a la cuenta del estudio: no se le cobra hasta reconectarla', extra: { studioId: ESTUDIO, cobros: 2 } }]);
});

test('arreglada y vuelta a parar la misma semana: el siguiente aviso espera al lunes', async () => {
  const e = estudioCon(1);
  const otra = () => { (e.db.tablas.recibos as Fila[]).push({ ...(e.db.tablas.recibos as Fila[])[0], id: 'r-otra', estado: 'PENDIENTE', proximo_reintento: '2027-03-04T00:00:00Z' }); };
  const total = [];
  for (const [dia, como] of [['2027-03-02', 'no puede'], ['2027-03-03', 'puede'], ['2027-03-04', 'no puede'], ['2027-03-08', 'no puede']] as const) {
    if (dia === '2027-03-04') otra();
    cuenta = como;
    await pasada(dia);
    total.push(e.avisos().length);
  }
  assert.deepEqual(total, [1, 1, 1, 2]);
});

test('sin nada que cobrar hoy no se avisa, aunque la cuenta no pueda', async () => {
  cuenta = 'no puede';
  const e = estudioCon(0);
  const { avisa } = await pasada('2027-03-03');
  assert.deepEqual([avisa, e.avisos()], [false, []]);
});

test('un cobro que se salta por otra cosa (sin tarjeta) no avisa de Stripe', async () => {
  cuenta = 'no puede';
  const e = estudioCon(1);
  Object.assign((e.db.tablas.socios as Fila[])[0], { stripe_payment_method_id: null });
  const { fin } = await pasada('2027-03-03');
  assert.deepEqual([fin.omitidos, fin.stripeNoDeja, e.avisos()], [1, 0, []]);
});

test('si el aviso no se puede guardar, el trabajo termina igual', async () => {
  cuenta = 'no puede';
  const e = estudioCon(2);
  e.db.fallarSiguienteEscritura('notification', 'insert');
  const { fin } = await pasada('2027-03-03');
  assert.equal(fin.stripeNoDeja, 2);
  assert.deepEqual(e.avisos(), []);
  // Y como no quedó guardado, la pasada siguiente sí lo manda.
  await pasada('2027-03-04');
  assert.equal(e.avisos().length, 1);
});

// ── El correo del aviso se rechazó: hasta el lunes no hay otro aviso, así que se vuelve a intentar ese mismo ──
/** Primer día con la cuenta parada, y su correo acaba en `estado`. */
async function avisoConCorreo(estado: 'FAILED' | 'SENT') {
  process.env.RESEND_API_KEY = 're_de_mentira';
  cuenta = 'no puede';
  const e = estudioCon(1);
  await pasada('2027-03-03');
  const entregas = () => (e.db.tablas.notification_delivery as Fila[]);
  const correo = entregas().find(d => d.channel === 'EMAIL')!;
  assert.deepEqual([correo.status, correo.attempts], ['PENDING', 0], 'lo que no llega a intentarse es cosa del barrido, no de esto');
  Object.assign(correo, { status: estado, attempts: 1 });
  return { ...e, correo, id: e.avisos()[0].id };
}

test('correo rechazado y la cuenta sigue parada: al día siguiente sale el mismo aviso, una vez, sin crear otro', async () => {
  const e = await avisoConCorreo('FAILED');
  await pasada('2027-03-04');
  assert.deepEqual(g.__correos.map(c => [c.para, c.clave]), [[['estudio@example.com'], `noti-${e.id}`]]);
  // Sale un día después de escribirse: dice de qué día habla, no «hoy».
  assert.match(g.__correos[0].html, /sin hacer el 3 de marzo: 1\./);
  assert.doesNotMatch(g.__correos[0].html, /sin hacer hoy/);
  assert.deepEqual([e.correo.status, e.correo.attempts], ['SENT', 2]);
  await pasada('2027-03-05');
  assert.equal(g.__correos.length, 1, 'ya salió: no se repite');
  assert.deepEqual([e.avisos().length, e.recibos(), cobrosPedidos()], [1, [['PENDIENTE', 0]], 0]);
});

test('lo rechazan otra vez: queda como rechazado, un intento por día, y el trabajo termina igual', async () => {
  const e = await avisoConCorreo('FAILED');
  g.__resend = 'rechaza';
  assert.equal((await pasada('2027-03-04')).fin.stripeNoDeja, 1);
  await pasada('2027-03-05');
  assert.equal(g.__correos.length, 2);
  assert.deepEqual([e.correo.status, e.correo.attempts, e.correo.error], ['FAILED', 3, 'dominio sin verificar']);
});

test('no se reenvía si ya salió, si ya lo leyó o lo archivó, si la cuenta ya cobra ni si es otro aviso', async () => {
  await avisoConCorreo('SENT');
  await pasada('2027-03-04');
  const leido = await avisoConCorreo('FAILED');
  leido.avisos()[0].read_at = '2027-03-03T10:00:00Z';
  await pasada('2027-03-04');
  const archivado = await avisoConCorreo('FAILED');
  archivado.avisos()[0].archived_at = '2027-03-03T10:00:00Z';
  await pasada('2027-03-04');
  await avisoConCorreo('FAILED');
  cuenta = 'puede';
  await pasada('2027-03-04');
  const otro = await avisoConCorreo('SENT');
  (otro.db.tablas.notification as Fila[]).push({ ...otro.avisos()[0], id: 'not-otro', event_type: 'sistema.stripe_desconectado', dedup_key: 'stripe-off:studio-arnes:x:u' });
  (otro.db.tablas.notification_delivery as Fila[]).push({ ...otro.correo, id: 'del-otro', notification_id: 'not-otro', status: 'FAILED' });
  await pasada('2027-03-04');
  assert.deepEqual(g.__correos, []);
});

test('con dos personas, solo a la que no lo ha leído', async () => {
  const e = await avisoConCorreo('FAILED');
  (e.db.tablas.notification as Fila[]).push({ ...e.avisos()[0], id: 'not-otra', dedup_key: `${String(e.avisos()[0].dedup_key).split(':').slice(0, 3).join(':')}:u-otra`, read_at: '2027-03-03T10:00:00Z' });
  (e.db.tablas.notification_delivery as Fila[]).push({ ...e.correo, id: 'del-otra', notification_id: 'not-otra' });
  await pasada('2027-03-04');
  assert.deepEqual(g.__correos.map(c => c.clave), [`noti-${e.id}`]);
});

test('el correo ya le llegó y solo falló el push: no se le dice lo mismo otra vez al día siguiente', async () => {
  const e = await avisoConCorreo('SENT');
  const push = (e.db.tablas.notification_delivery as Fila[]).find(d => d.channel === 'PUSH')!;
  Object.assign(push, { status: 'FAILED', attempts: 1 });
  await pasada('2027-03-04');
  assert.deepEqual([push.status, push.attempts, g.__correos], ['FAILED', 1, []]);
  // Sin correo al que escribirle, el push es lo único que tiene: ese sí se vuelve a intentar.
  e.correo.status = 'SKIPPED';
  await pasada('2027-03-05');
  assert.equal(push.attempts, 2);
});

test('cambia la semana: sale el aviso nuevo y el correo rechazado de la anterior no se rescata', async () => {
  const e = await avisoConCorreo('FAILED');
  await pasada('2027-03-08');
  assert.deepEqual([e.avisos().length, e.correo.status, g.__correos], [2, 'FAILED', []]);
  // Y el martes tampoco: el reenvío es solo del de esta semana.
  await pasada('2027-03-09');
  assert.deepEqual([e.avisos().length, e.correo.status, g.__correos], [2, 'FAILED', []]);
});

test('el proveedor de correo se queda colgado: a los 20 segundos se sigue, y nos enteramos', async () => {
  await avisoConCorreo('FAILED');
  g.__resend = 'cuelga';
  const dia = pasada('2027-03-04', ['Date', 'setTimeout']);
  while (!g.__correos.length) await new Promise(r => setImmediate(r));
  mock.timers.tick(20_000);
  assert.equal((await dia).fin.stripeNoDeja, 1);
  assert.ok(g.__sentry.some(s => /no ha terminado a tiempo/.test(s.mensaje)));
  mock.timers.reset();
});

test('Stripe nos niega el acceso: ni aviso nuevo ni reenvío del que hubiera', async () => {
  const e = await avisoConCorreo('FAILED');
  cuenta = 'sin acceso';
  const { fin } = await pasada('2027-03-04');
  assert.deepEqual([fin.stripeNoDeja, e.avisos().length, e.correo.status, g.__correos, cobrosPedidos()], [0, 1, 'FAILED', [], 0]);
});

test('si no se puede mirar qué se rechazó, nos enteramos nosotros y el trabajo termina', async () => {
  const e = await avisoConCorreo('FAILED');
  const cliente = e.db.cliente as { from: (t: string) => { select: (...a: unknown[]) => unknown } };
  arnes.usarBase({ ...e.db, cliente: { ...cliente, from: (t: string) => {
    const q = cliente.from(t);
    return t !== 'notification' ? q : new Proxy(q, { get: (o, k) => (k === 'select' ? () => { throw new Error('base caída'); } : Reflect.get(o, k)) });
  } } } as never);
  assert.equal((await pasada('2027-03-04')).fin.stripeNoDeja, 1);
  assert.deepEqual([g.__correos, g.__sentry.map(s => s.mensaje).filter(m => m.startsWith('excepción'))], [[], ['excepción: base caída']]);
});
