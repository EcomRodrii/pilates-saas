// La cadena que ninguna prueba recorría entera: comprar el bono en la pantalla → reservar con ESE bono → cancelar → y que
// siga habiendo un recibo y una factura. Motor de iPhone (WebKit), app montada y Supabase local. Datos inventados.
// Lo ya demostrado no se repite: tercera clase rechazada, última plaza y lista de espera (../mix4-base-real); tarjeta
// rechazada, 3DS, aviso repetido y devoluciones (supabase/tests/bonos-combinados*.test.ts, pos-devolver-bono.test.ts).
// Con SIMULADOR_PUERTO el cobro es SIMULADO; con una clave `…_test_` de un sandbox, el mismo recorrido va a Stripe TEST.
import { mkdirSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { chromium, devices, webkit } from '@playwright/test';
import Stripe from 'stripe';
import { STRIPE_STUB } from '../../../e2e/stripe-stub.ts';
import { cartero } from './cartero.mjs';

const { SUPABASE_LOCAL_URL: URL_BASE, SUPABASE_LOCAL_ANON_KEY: ANON, SUPABASE_LOCAL_SERVICE_ROLE_KEY: SERVICIO, SIMULADOR_PUERTO, STRIPE_SECRET_KEY, STRIPE_CONNECT_WEBHOOK_SECRET } = process.env;
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_BASE ?? '')) throw new Error('Solo contra un Supabase local');
if (!/^(sk|rk)_test_/.test(STRIPE_SECRET_KEY ?? '')) throw new Error('Solo con una clave de prueba de Stripe');
const SIMULADO = !!SIMULADOR_PUERTO;
const MOTOR = process.argv[2] === 'chrome' ? 'chrome' : 'webkit';
const WEB = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const BUZON = `http://localhost:${process.env.BUZON_PUERTO ?? SIMULADOR_PUERTO}`;
const SALIDA = 'mix4-evidencia/';
mkdirSync(SALIDA, { recursive: true });

const stripe = new Stripe(STRIPE_SECRET_KEY, SIMULADO ? { host: 'localhost', port: SIMULADOR_PUERTO, protocol: 'http' } : {});
if ((await stripe.balance.retrieve()).livemode !== false) throw new Error('Esta clave mueve dinero real');
const CUENTA = SIMULADO ? `acct_ficticia${MOTOR}` : process.env.STRIPE_TEST_CUENTA;
if (!CUENTA) throw new Error('Falta la cuenta conectada de prueba');

const cliente = (clave) => createClient(URL_BASE, clave, { auth: { persistSession: false, autoRefreshToken: false } });
const db = cliente(SERVICIO);
const ok = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };

// ── Siembra: un estudio por motor, para que una segunda vuelta no herede nada de la primera ──
const S = `estudio-compra-${MOTOR}`;
const id = (x) => `${x}-${MOTOR}`;
const CLAVE = 'ficticia-1234';
// Ni reservado (la app no escribe a esos) ni entregable: `.local` no existe en internet, y el correo va al buzón de aquí.
const correoDe = (quien) => `${quien}-${MOTOR}@clientas-ficticias.local`;
const cuenta = async (email) => (await ok(db.auth.admin.createUser({ email, password: CLAVE, email_confirm: true }))).user.id;
await ok(db.from('studios').insert({
  id: S, slug: S, nombre: 'Estudio Ficticio', plan: 'ESTUDIO', owner_auth_user_id: await cuenta(correoDe('duena')), stripe_account_id: CUENTA,
  nif: 'B12345674', razon_social: 'Estudio Ficticio SL', direccion: 'Calle Inventada 1', ciudad: 'Ciudad de Prueba', codigo_postal: '00000', iva_por_defecto: 21,
  politica_privacidad: 'Privacidad de prueba.', terminos_servicio: 'Condiciones de prueba.',
  cancelacion_ventana_horas: 1, // Ningún interruptor de los bonos a mano: así nace cualquier estudio.
}));
for (const [t, nombre] of [['reformer', 'Reformer'], ['yoga', 'Yoga'], ['fuerza', 'Pilates Fuerza']]) {
  await ok(db.from('tipos_clase').insert({ id: id(t), studio_id: S, nombre }));
}
for (const [plan, nombre, precio, uno, dos] of [['mix4', 'Mix 4', 69, ['reformer'], ['yoga', 'fuerza']], ['fusion4', 'Fusión 4', 55, ['yoga'], ['fuerza']]]) {
  await ok(db.from('planes_tarifa').insert({
    id: id(plan), studio_id: S, nombre, precio, tipo: 'BONO', activo: true, sesiones: 4, validez_dias: 30,
    reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: uno.map(id) }, { id: 'g2', sesiones: 2, tipos: dos.map(id) }],
  }));
  for (const t of [...uno, ...dos]) await ok(db.from('plan_tipos_clase').insert({ studio_id: S, plan_id: id(plan), tipo_clase_id: id(t) }));
}
for (const n of ['ana', 'bea']) {
  await ok(db.from('socios').insert({
    id: id(n), studio_id: S, nombre: n === 'ana' ? 'Ana' : 'Bea', apellidos: 'Ficticia', email: correoDe(n), auth_user_id: await cuenta(correoDe(n)),
    aceptacion_fecha: new Date().toISOString(), aceptacion_firma: 'Ficticia', aceptacion_version: 'v1',
  }));
}
const clase = async (nombre, tipo, minutos) => {
  const inicio = Date.now() + minutos * 60_000;
  await ok(db.from('sesiones').insert({ id: id(nombre), studio_id: S, tipo_clase_id: id(tipo), aforo_maximo: 10, inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 50 * 60_000).toISOString() }));
};
const DIA = 24 * 60;
await clase('reformer-1', 'reformer', 2 * DIA);
await clase('yoga-1', 'yoga', 4 * DIA);
await clase('fuerza-1', 'fuerza', 5 * DIA);
// Empieza dentro de la hora que pide el estudio para cancelar. Desde el principio: la app guarda el horario un minuto.
await clase('fuerza-ya', 'fuerza', 50);

// ── Comprobaciones: en cada paso, la pantalla y las filas; para en el primer descuadre y no reintenta ──
const igual = (que, tiene, quiere) => {
  const si = quiere instanceof RegExp ? quiere.test(tiene) : JSON.stringify(tiene) === JSON.stringify(quiere);
  console.log(`${si ? 'BIEN' : 'MAL '} | ${que} | ${typeof tiene === 'string' ? tiene.slice(0, 300) : JSON.stringify(tiene)}`);
  if (!si) throw new Error(`descuadre: ${que}`);
};
const hasta = async (que, leer, quiere, segundos = 60) => {
  let v;
  for (const fin = Date.now() + segundos * 1000; Date.now() < fin; await new Promise((r) => setTimeout(r, 500))) {
    v = await leer();
    if (JSON.stringify(v) === JSON.stringify(quiere)) break;
  }
  igual(que, v, quiere);
};
const bonos = async (n) => (await ok(db.from('suscripciones').select('id, plan_id, estado, fecha_inicio, fecha_fin, sesiones_restantes, bolsas').eq('studio_id', S).eq('socio_id', id(n))))
  .map((b) => ({ id: b.id, plan: b.plan_id, estado: b.estado, quedan: b.sesiones_restantes, bolsas: b.bolsas?.map((g) => g.restantes), dias: Math.round((Date.parse(b.fecha_fin) - Date.parse(b.fecha_inicio)) / 864e5) }));
const saldo = async (n) => (await bonos(n)).map((b) => b.bolsas);
const recibos = (n) => ok(db.from('recibos').select('id, importe, estado, metodo_cobro').eq('studio_id', S).eq('socio_id', id(n)));
const facturas = async (n) => ok(db.from('facturas').select('recibo_id, numero_completo, base_imponible, cuota_iva, total').eq('studio_id', S).in('recibo_id', (await recibos(n)).map((r) => r.id)));
const reserva = async (n, s) => (await ok(db.from('reservas').select('estado, bono_grupo_id, bono_suscripcion_id, cancelada_tardia').eq('studio_id', S).eq('socio_id', id(n)).eq('sesion_id', id(s))))
  .map((r) => [r.estado, r.bono_grupo_id, r.bono_suscripcion_id, r.cancelada_tardia === true]);
const correos = async (n) => (await (await fetch(`${BUZON}/control`)).json()).correos.filter((c) => [c.to].flat().includes(correoDe(n)) && /^Pago/.test(c.subject));
/** Cobrado y sin devolver de esta cuenta, según Stripe (o el simulador). */
const cobrado = async (desde) => (await stripe.paymentIntents.list({ limit: 100, created: { gte: desde } }, { stripeAccount: CUENTA })).data.filter((p) => p.status === 'succeeded').map((p) => p.amount);
const cuentas = async (n) => ({ bonos: (await bonos(n)).length, recibos: (await recibos(n)).length, facturas: (await facturas(n)).length, correos: (await correos(n)).length });
const UNO = { bonos: 1, recibos: 1, facturas: 1, correos: 1 };

const nacido = await ok(db.from('studios').select('*').eq('id', S).single());
igual('el estudio nace con el editor de bonos combinados, la venta cerrada y pidiendo plan para reservar, sin tocar nada',
  [nacido.bonos_combinados_activo, nacido.bonos_combinados_venta_abierta, nacido.bonos_combinados_tarifa_cerrada, nacido.bonos_combinados_cobro_abierto, nacido.reserva_exigir_plan],
  [true, false, 'OCULTAS', 'RESPETAR', true]);
// Lo único que hace el paso 2 (supabase/verificacion/bonos-combinados/abrir-venta-en-todos.sql). Desde aquí, todo es a la venta.
await ok(db.from('studios').update({ bonos_combinados_venta_abierta: true }).eq('id', S));

// ── Navegador ──
const PUENTE = `(() => {
  const fabrica = window.Stripe;
  const secretoDe = (o) => (o && o.clientSecret) || (o && o.elements && o.elements.__vigentes.clientSecret);
  window.Stripe = function () {
    const s = fabrica.apply(this, arguments);
    s.confirmPayment = (o) => window.__cobroSimulado(secretoDe(o), true);
    s.retrievePaymentIntent = (secreto) => window.__cobroSimulado(secreto, false);
    return s;
  };
})();`;
/** Lo que haría Stripe.js: confirmar o mirar ESE cobro con su secreto, en el simulador. */
async function cobroSimulado(secreto, confirmar) {
  const r = await fetch(`http://localhost:${SIMULADOR_PUERTO}/v1/payment_intents/${secreto.split('_secret_')[0]}${confirmar ? '/confirm' : ''}`, {
    method: confirmar ? 'POST' : 'GET', headers: { 'stripe-account': CUENTA, 'content-type': 'application/x-www-form-urlencoded' },
    ...(confirmar ? { body: new URLSearchParams({ client_secret: secreto }) } : {}),
  });
  const j = await r.json();
  return r.ok ? { paymentIntent: { id: j.id, status: j.status } } : { error: j.error };
}
const DE_STRIPE = /(^|\.)(stripe\.(com|network)|stripecdn\.com)$/;
const navegador = await (MOTOR === 'chrome' ? chromium.launch({ channel: 'chrome' }) : webkit.launch());
const paginas = [];
const sesiones = {};
async function sesionDe(quien) {
  const ctx = await navegador.newContext({ ...devices['iPhone 13'], timezoneId: 'Europe/Madrid', locale: 'es-ES', serviceWorkers: 'block' });
  if (SIMULADO) await ctx.exposeFunction('__cobroSimulado', cobroSimulado);
  await ctx.route((u) => /^https?:/.test(String(u)), (r) => {
    const { hostname } = new URL(r.request().url());
    if (['localhost', '127.0.0.1'].includes(hostname)) return r.fallback();
    if (!DE_STRIPE.test(hostname)) return r.abort();
    if (!SIMULADO) return r.fallback();
    return hostname === 'js.stripe.com' ? r.fulfill({ contentType: 'application/javascript', body: STRIPE_STUB + PUENTE }) : r.abort();
  });
  sesiones[quien] = (await ok(cliente(ANON).auth.signInWithPassword({ email: correoDe(quien), password: CLAVE }))).session;
  await ctx.addInitScript((v) => { window.print = () => {}; if (!localStorage.getItem('sb-portal-auth')) localStorage.setItem('sb-portal-auth', v); }, JSON.stringify(sesiones[quien]));
  return async (ruta) => {
    const p = await ctx.newPage();
    paginas.push(p);
    p.setDefaultTimeout(30_000);
    // Cada pantalla, con su dirección: el límite de peticiones es por IP y aquí todo saldría de la misma.
    const ip = `10.${MOTOR === 'chrome' ? 3 : 2}.0.${paginas.length}`;
    await p.route(`${WEB}/api/**`, (r) => r.fallback({ headers: { ...r.request().headers(), 'x-forwarded-for': ip } }));
    p.on('response', (r) => { if (r.url().startsWith(`${WEB}/api/`) && r.status() >= 400) console.log(`   ${quien} ← ${r.status()} ${new URL(r.url()).pathname}`); });
    p.on('pageerror', (e) => console.log(`   error de la página: ${e.message.slice(0, 160)}`));
    await p.goto(`${WEB}/portal/${S}/${ruta}`, { waitUntil: 'domcontentloaded' });
    return p;
  };
}
const limpio = (t) => t.replace(/\s+/g, ' ').trim();
const texto = async (p) => limpio(await p.locator('body').innerText());
const foto = (p, nombre) => p.screenshot({ path: `${SALIDA}${MOTOR}-${nombre}.png`, fullPage: true });
/** Abre la compra de un bono y la deja en el paso de pagar. */
async function hastaPagar(abrir, nombre, precio) {
  const p = await abrir('comprar');
  await p.getByRole('button', { name: new RegExp(`^Comprar por ${precio}`) }).first().click();
  const hoja = p.getByRole('dialog', { name: `Comprar ${nombre}` });
  await hoja.getByRole('checkbox').check();
  await hoja.getByRole('button', { name: 'Continuar al pago' }).click();
  return { p, hoja };
}
/** Solo en Stripe TEST: teclea la tarjeta de prueba en el formulario de Stripe. */
async function teclearTarjeta(p) {
  for (const [campo, valor] of [['number', '4242424242424242'], ['expiry', '1234'], ['cvc', '123']]) {
    let l;
    for (const fin = Date.now() + 40_000; !l && Date.now() < fin; await p.waitForTimeout(300)) {
      for (const f of p.frames()) { const x = f.locator(`input[name="${campo}"]`).first(); if (/stripe/.test(f.url()) && await x.isVisible().catch(() => false)) { l = x; break; } }
    }
    if (!l) throw new Error(`Stripe no pinta el campo ${campo}`);
    await l.click();
    await l.pressSequentially(valor, { delay: 25 });
  }
}
const reservar = async (abrir, s) => {
  const p = await abrir(`reservar/${id(s)}`);
  await p.locator('.cta-flotante').getByRole('button', { name: /^Reservar/ }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: /^(Confirmar|Reservar)/ }).first().click();
  return p;
};
const cancelarLaProxima = async (abrir) => {
  const p = await abrir('mis-reservas');
  await p.getByRole('button', { name: /^Cancelar$/ }).first().click();
  const dialogo = p.getByRole('dialog');
  await dialogo.getByRole('button', { name: /^Sí, cancelar/ }).waitFor();
  const avisa = limpio(await dialogo.innerText());
  await dialogo.getByRole('button', { name: /^Sí, cancelar/ }).click();
  return { p, avisa };
};
/** «Mis membresías»: el saldo que lee ella, actividad por actividad. */
const leeSaldo = async (abrir, nombre, quiere, captura) => {
  const p = await abrir('bonos');
  let dice = '';
  for (let i = 1; i <= 60 && !quiere.test(dice); i++) {
    await p.waitForTimeout(500);
    if (i % 20 === 0) await p.reload({ waitUntil: 'domcontentloaded' });
    dice = await texto(p);
  }
  await foto(p, captura);
  igual(nombre, dice.match(quiere)?.[0] ?? dice, quiere);
};
const correoLegible = (c) => limpio(c.html.replace(/<style[^]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replaceAll('&nbsp;', ' ').replaceAll('&euro;', '€'));

const reparto = cartero({ stripe, cuenta: CUENTA, secreto: STRIPE_CONNECT_WEBHOOK_SECRET, destino: `${WEB}/api/stripe/webhook` });
const inicio = Math.floor(Date.now() / 1000);
console.log(`Motor: ${MOTOR} · cobros: ${SIMULADO ? 'SIMULADOS (no es Stripe TEST)' : 'Stripe TEST'}`);
try {
  const ana = await sesionDe('ana');
  const bea = await sesionDe('bea');

  // 1. Comprar Mix 4 con tarjeta en la app.
  {
    const { p, hoja } = await hastaPagar(ana, 'Mix 4', 69);
    const pagar = hoja.getByRole('button', { name: /^Pagar 69/ });
    await pagar.waitFor();
    if (!SIMULADO) await teclearTarjeta(p);
    await pagar.click();
    await hoja.getByText('Compra realizada').waitFor({ timeout: 90_000 });
    await foto(p, '1-compra-hecha');
    igual('lo que lee al comprar', limpio(await hoja.getByTestId('compra-entregada').innerText()), /^Mix 4 activo · te quedan 4 clases hasta el /);
  }
  const [suBono] = await bonos('ana');
  igual('un bono 2 + 2 a 30 días', suBono, { id: suBono.id, plan: id('mix4'), estado: 'ACTIVA', quedan: 4, bolsas: [2, 2], dias: 30 });
  const [recibo] = await recibos('ana');
  igual('el recibo', [Number(recibo.importe), recibo.estado, recibo.metodo_cobro], [69, 'COBRADO', 'TARJETA']);
  await hasta('un bono, un recibo, una factura y un correo', () => cuentas('ana'), UNO);
  const [factura] = await facturas('ana');
  igual('la factura cuadra con lo cobrado', [Number(factura.base_imponible), Number(factura.cuota_iva), Number(factura.total)], [57.02, 11.98, 69]);

  // 2. El correo de la compra, tal y como saldría. Se queda en el buzón de esta máquina.
  {
    const [correo] = await correos('ana');
    igual('asunto del correo', correo.subject, /^Pago confirmado: .*Mix 4/);
    const dice = correoLegible(correo);
    igual('el correo dice el importe', dice, /69,00/);
    igual('y el número de la factura', dice.includes(factura.numero_completo), true);
    igual('y lleva a sus recibos', correo.html.includes(`${WEB}/portal/${S}/pagos`), true);
    await hasta('queda anotado como enviado', async () => (await ok(db.from('comunicaciones_socio').select('tipo, estado').eq('studio_id', S).eq('socio_id', id('ana')).eq('tipo', 'recibo'))).map((c) => [c.tipo, c.estado]), [['recibo', 'ENVIADO']]);
  }

  // 3. Reservar con el bono recién comprado: cada clase sale de su actividad.
  await reservar(ana, 'reformer-1');
  await hasta('Reformer, con ese bono', () => reserva('ana', 'reformer-1'), [['CONFIRMADA', 'g1', suBono.id, false]]);
  await reservar(ana, 'yoga-1');
  await hasta('Yoga, con ese bono', () => reserva('ana', 'yoga-1'), [['CONFIRMADA', 'g2', suBono.id, false]]);
  igual('gasta una de cada', await saldo('ana'), [[1, 1]]);
  await leeSaldo(ana, 'y ella lo lee por actividad', /Reformer Te queda 1 de 2 Yoga o Pilates Fuerza Te queda 1 de 2/, '3-saldo-tras-reservar');

  // 4. Cancelar a tiempo: vuelve a su actividad, y el dinero no se toca.
  {
    const { p, avisa } = await cancelarLaProxima(ana);
    igual('antes de cancelar le dice que la recupera', avisa, /recuperas la sesión de tu bono/);
    await hasta('Reformer cancelada a tiempo', async () => (await reserva('ana', 'reformer-1')).map((r) => [r[0], r[3]]), [['CANCELADA', false]]);
    await foto(p, '4-cancelada-a-tiempo');
    await hasta('la sesión vuelve a Reformer', () => saldo('ana'), [[2, 1]]);
  }

  // 5. Cancelar fuera de plazo (el estudio pide 1 h): se avisa antes y la sesión no vuelve.
  await reservar(ana, 'fuerza-ya');
  await hasta('Fuerza gasta la última de su grupo', () => saldo('ana'), [[2, 0]]);
  {
    const { p, avisa } = await cancelarLaProxima(ana);
    igual('antes de cancelar le dice que no vuelve', avisa, /la sesión de tu bono no se devuelve/);
    await hasta('Fuerza cancelada tarde', async () => (await reserva('ana', 'fuerza-ya')).map((r) => [r[0], r[3]]), [['CANCELADA', true]]);
    await foto(p, '5-cancelada-tarde');
    igual('y no la devuelve', await saldo('ana'), [[2, 0]]);
  }
  await leeSaldo(ana, 'saldo final en pantalla', /Reformer Te quedan 2 de 2 Yoga o Pilates Fuerza Has usado tus 2/, '5-saldo-final');
  igual('reservar y cancelar no mueve dinero ni factura', await cuentas('ana'), UNO);
  igual('la factura es la misma', await facturas('ana'), [factura]);

  // 6. La factura, vista por ella y por nadie más.
  {
    const p = await ana(`pagos/${recibo.id}`);
    const bajar = p.getByRole('button', { name: 'Descargar factura' });
    await bajar.waitFor();
    igual('el recibo enseña su número de factura', (await texto(p)).includes(factura.numero_completo), true);
    await foto(p, '6-recibo');
    const [documento] = await Promise.all([p.waitForEvent('popup'), bajar.click()]);
    await documento.getByText('FACTURA', { exact: true }).waitFor();
    const dice = await texto(documento);
    igual('la factura dice emisor, NIF y clienta', [/Estudio Ficticio/.test(dice), dice.includes('B12345674'), dice.includes('Ana Ficticia'), dice.includes(factura.numero_completo)], [true, true, true, true]);
    igual('y los importes', dice, /Base imponible 57,02 € IVA \(21(\.00)?%\) 11,98 € TOTAL 69,00 €/);
    await foto(documento, '6-factura');
    const ajena = await fetch(`${WEB}/api/public/factura`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sesiones.bea.access_token}`, 'x-forwarded-for': '10.9.0.1' },
      body: JSON.stringify({ studioId: S, reciboId: recibo.id }),
    });
    igual('otra clienta no puede verla', [ajena.status, 'factura' in await ajena.json()], [401, false]);
  }

  // 7. Fusión 4 con Bizum: sale a la página de pago y vuelve con el bono puesto.
  if (SIMULADO) {
    const { p, hoja } = await hastaPagar(bea, 'Fusión 4', 55);
    await hoja.getByRole('button', { name: 'Pagar con Bizum' }).click();
    const enPagina = p.getByRole('button', { name: 'Pagar con Bizum (simulado)' });
    await enPagina.waitFor();
    igual('la página cobra 55 € y admite tarjeta y Bizum', await texto(p), /55\.00 € · card, bizum/);
    await enPagina.click();
    await p.waitForURL(`**/portal/${S}/bonos?*compra=ok*`);
    await p.getByText('Fusión 4').first().waitFor({ timeout: 60_000 });
    await foto(p, '7-vuelve-de-bizum');
    igual('un bono 2 + 2 a 30 días', (await bonos('bea')).map(({ id: _, ...b }) => b), [{ plan: id('fusion4'), estado: 'ACTIVA', quedan: 4, bolsas: [2, 2], dias: 30 }]);
    igual('recibo por Bizum', (await recibos('bea')).map((r) => [Number(r.importe), r.estado, r.metodo_cobro]), [[55, 'COBRADO', 'BIZUM']]);
    await hasta('un bono, un recibo, una factura y un correo', () => cuentas('bea'), UNO);
    igual('la factura cuadra con lo cobrado', (await facturas('bea')).map((f) => [Number(f.base_imponible), Number(f.cuota_iva), Number(f.total)]), [[45.45, 9.55, 55]]);
    const [suyo] = await bonos('bea');
    await reservar(bea, 'fuerza-1');
    await hasta('Fuerza sale de su grupo', () => reserva('bea', 'fuerza-1'), [['CONFIRMADA', 'g2', suyo.id, false]]);
    igual('y Yoga sigue entera', await saldo('bea'), [[2, 1]]);
  } else console.log('SIN PROBAR | Bizum en Stripe TEST: hay que pagarlo a mano en la página de Stripe');

  igual('cobrado en total: un cargo por compra', (await cobrado(inicio)).toSorted((a, b) => a - b), SIMULADO ? [5500, 6900] : [6900]);
  if (SIMULADO) igual('el simulador no se ha inventado respuestas', (await (await fetch(`${BUZON}/control`)).json()).sinSimular, []);
  console.log(`   avisos de pago entregados: ${reparto.resumen().join(' · ')}`);
  console.log(`   correos que habrían salido: ${(await (await fetch(`${BUZON}/control`)).json()).correos.map((c) => c.subject).join(' · ')}`);
  console.log(`TODO BIEN en ${MOTOR}${SIMULADO ? ' con cobros SIMULADOS: no demuestra Stripe TEST' : ' con Stripe TEST'}`);
} catch (e) {
  console.log(`PARO en ${MOTOR}: ${e.message.slice(0, 800)}`);
  console.log(`   avisos de pago entregados: ${reparto.resumen().join(' · ') || 'ninguno'}`);
  for (const [i, p] of paginas.slice(-2).entries()) {
    await foto(p, `fallo-${i}`).catch(() => {});
    console.log(`   en pantalla (${p.url()}): ${(await texto(p).catch(() => '')).slice(0, 900)}`);
  }
  process.exitCode = 1;
} finally {
  await reparto.parar().catch((e) => { console.log(`PARO del cartero: ${e.message}`); process.exitCode = 1; });
  await navegador.close();
}
