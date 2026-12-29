// Mix 4 de punta a punta: navegador real → app montada → Supabase local real (PostgREST, Auth, RPC). Datos inventados,
// sin Stripe: el bono se siembra como entregado. En cada paso se miran la pantalla Y las filas; para en el primer
// descuadre y no reintenta. Las reglas en SQL ya las cubre supabase/tests/bonos-combinados.test.ts.
import { mkdirSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';

const { SUPABASE_LOCAL_URL: URL_BASE, SUPABASE_LOCAL_ANON_KEY: ANON, SUPABASE_LOCAL_SERVICE_ROLE_KEY: SERVICIO } = process.env;
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_BASE ?? '')) throw new Error('Solo contra un Supabase local');
const WEB = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const SALIDA = 'mix4-evidencia/';
mkdirSync(SALIDA, { recursive: true });

const cliente = (clave) => createClient(URL_BASE, clave, { auth: { persistSession: false, autoRefreshToken: false } });
const db = cliente(SERVICIO);
const ok = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };

// ── Siembra ──
const S = 'estudio-mix4-ci';
const CLAVE = 'ficticia-1234';
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const cuenta = async (email) => (await ok(db.auth.admin.createUser({ email, password: CLAVE, email_confirm: true }))).user.id;

await ok(db.from('studios').insert({
  id: S, slug: S, nombre: 'Estudio Ficticio', plan: 'ESTUDIO', owner_auth_user_id: await cuenta('duena@prueba.invalid'),
  politica_privacidad: 'Privacidad de prueba.', terminos_servicio: 'Condiciones de prueba.',
  bonos_combinados_activo: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR',
  bonos_combinados_venta_abierta: true, reserva_exigir_plan: true, cancelacion_ventana_horas: 1,
}));
for (const [id, nombre] of [['reformer', 'Reformer'], ['yoga', 'Yoga'], ['fuerza', 'Pilates Fuerza']]) {
  await ok(db.from('tipos_clase').insert({ id, studio_id: S, nombre }));
}
await ok(db.from('planes_tarifa').insert({
  id: 'mix4', studio_id: S, nombre: 'Mix 4', precio: 69, tipo: 'BONO', activo: true, sesiones: 4, validez_dias: 30,
  reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: ['reformer'] }, { id: 'g2', sesiones: 2, tipos: ['yoga', 'fuerza'] }],
}));
for (const t of ['reformer', 'yoga', 'fuerza']) await ok(db.from('plan_tipos_clase').insert({ studio_id: S, plan_id: 'mix4', tipo_clase_id: t }));
for (const n of ['ana', 'bea']) {
  await ok(db.from('socios').insert({
    id: n, studio_id: S, nombre: n === 'ana' ? 'Ana' : 'Bea', apellidos: 'Ficticia', email: `${n}@prueba.invalid`,
    auth_user_id: await cuenta(`${n}@prueba.invalid`),
    aceptacion_fecha: new Date().toISOString(), aceptacion_firma: 'Ficticia', aceptacion_version: 'v1',
  }));
  await ok(db.from('suscripciones').insert({ id: `sus-${n}`, studio_id: S, socio_id: n, plan_id: 'mix4', estado: 'ACTIVA', fecha_inicio: dia(0) }));
}
// Días elegidos para que la clase que se cancela desde «Mis reservas» sea siempre la más próxima de esa clienta.
for (const [id, tipo, d, aforo = 10] of [
  ['yoga-1', 'yoga', 2], ['unica', 'yoga', 3, 1], ['reformer-1', 'reformer', 4], ['reformer-2', 'reformer', 5],
  ['reformer-3', 'reformer', 6], ['fuerza-1', 'fuerza', 8], ['yoga-2', 'yoga', 9],
]) {
  await ok(db.from('sesiones').insert({ id, studio_id: S, tipo_clase_id: tipo, aforo_maximo: aforo, inicio: `${dia(d)}T10:00:00Z`, fin: `${dia(d)}T10:50:00Z` }));
}

// ── Comprobaciones ──
const saldo = async (socio) => (await ok(db.from('suscripciones').select('bolsas').eq('id', `sus-${socio}`).single())).bolsas.map((g) => g.restantes);
const filas = async (socio, sesion) => (await ok(db.from('reservas').select('estado, bono_grupo_id').eq('studio_id', S).eq('socio_id', socio).eq('sesion_id', sesion))).map((r) => [r.estado, r.bono_grupo_id]);
const estados = async (socio, sesion) => (await filas(socio, sesion)).map((f) => f[0]);
const igual = (que, tiene, quiere) => {
  const si = quiere instanceof RegExp ? quiere.test(tiene) : JSON.stringify(tiene) === JSON.stringify(quiere);
  console.log(`${si ? 'BIEN' : 'MAL '} | ${que} | ${typeof tiene === 'string' ? tiene.slice(0, 300) : JSON.stringify(tiene)}`);
  if (!si) throw new Error(`descuadre: ${que}`);
};
const hasta = async (que, leer, quiere) => {
  let v;
  for (const fin = Date.now() + 30_000; Date.now() < fin; await new Promise((r) => setTimeout(r, 500))) {
    v = await leer();
    if (JSON.stringify(v) === JSON.stringify(quiere)) break;
  }
  igual(que, v, quiere);
};

// ── Navegador ──
const navegador = await chromium.launch({ channel: 'chrome' });
const paginas = [];
async function sesionDe(quien) {
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid', locale: 'es-ES', serviceWorkers: 'block' });
  await ctx.route((u) => /^https?:/.test(String(u)), (r) => (['localhost', '127.0.0.1'].includes(new URL(r.request().url()).hostname) ? r.fallback() : r.abort()));
  const { session } = await ok(cliente(ANON).auth.signInWithPassword({ email: `${quien}@prueba.invalid`, password: CLAVE }));
  await ctx.addInitScript((v) => { if (!localStorage.getItem('sb-portal-auth')) localStorage.setItem('sb-portal-auth', v); }, JSON.stringify(session));
  return async (ruta) => {
    const p = await ctx.newPage();
    paginas.push(p);
    p.setDefaultTimeout(30_000);
    // Cada pantalla, con su dirección: el límite de peticiones es por IP y aquí todo saldría de la misma.
    const ip = `10.1.0.${paginas.length}`;
    await p.route(`${WEB}/api/**`, (r) => r.fallback({ headers: { ...r.request().headers(), 'x-forwarded-for': ip } }));
    p.on('response', (r) => { if (r.url().startsWith(`${WEB}/api/`) && r.status() >= 400) console.log(`   ${quien} ← ${r.status()} ${new URL(r.url()).pathname}`); });
    p.on('response', async (r) => {
      if (r.url().includes('/api/public/reserva') && r.request().method() === 'POST') console.log(`   API ${quien} ${r.status()} ${(await r.text().catch(() => '')).slice(0, 220)}`);
    });
    await p.goto(`${WEB}/portal/${S}/${ruta}`, { waitUntil: 'domcontentloaded' });
    return p;
  };
}
const texto = async (p) => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
const foto = (p, nombre) => p.screenshot({ path: `${SALIDA}${nombre}.png`, fullPage: true });
const ficha = async (abrir, sesion) => { const p = await abrir(`reservar/${sesion}`); await p.locator('.cta-flotante').getByRole('button').first().waitFor(); return p; };
const reservar = async (p) => {
  await p.locator('.cta-flotante').getByRole('button', { name: /^(Reservar|Unirme)/ }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: /^(Confirmar|Reservar|Unirme|Apuntarme)/ }).first().click();
};
const cancelarLaProxima = async (abrir) => {
  const p = await abrir('mis-reservas');
  await p.getByRole('button', { name: /^Cancelar$/ }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: /^(Sí|Cancelar)/ }).first().click();
  return p;
};

try {
  igual('saldo inicial de Ana y de Bea', [await saldo('ana'), await saldo('bea')], [[2, 2], [2, 2]]);
  const ana = await sesionDe('ana');
  const bea = await sesionDe('bea');

  // Se abre ANTES de gastar: esta pantalla sigue creyendo que quedan dos de Reformer.
  const atrasada = await ficha(ana, 'reformer-3');
  await atrasada.waitForTimeout(3000);
  await atrasada.route('**/api/public/studio-data', (r) => r.abort());
  for (const s of ['reformer-1', 'reformer-2']) {
    const p = await ficha(ana, s);
    await reservar(p);
    await hasta(`Ana reserva ${s}`, () => filas('ana', s), [['CONFIRMADA', 'g1']]);
    await foto(p, s);
  }
  igual('Reformer gastado, suelo intacto', await saldo('ana'), [0, 2]);

  // La app se refresca sola (tiempo real). Para que el rechazo lo dé el SERVIDOR, a esta pantalla se le corta la
  // recarga de datos: es el caso de quien reserva con lo que tiene delante desde hace un rato.
  console.log('   pantalla atrasada antes de pulsar: ' + (await texto(atrasada)).slice(0, 500));
  await foto(atrasada, 'tercera-antes');
  // Al abrir la hoja, la app pregunta al servidor cómo se pagaría (solo lectura, base real) y ya no deja confirmar.
  const cobertura = atrasada.waitForResponse((r) => r.url().includes('/api/public/cobertura-reserva'), { timeout: 60_000 });
  await atrasada.locator('.cta-flotante').getByRole('button', { name: /^Reservar/ }).first().click();
  const c = await (await cobertura).json();
  console.log('   cobertura del servidor: ' + JSON.stringify(c).slice(0, 300));
  igual('3.ª: el servidor dice que este bono no la paga', c.puede, false);
  await atrasada.getByText(/Ya has usado las sesiones de tu bono/).first().waitFor();
  await foto(atrasada, 'tercera-rechazada');
  // Y aunque alguien se salte la hoja: la MISMA petición de reserva de la app, desde esta pantalla.
  const intento = await atrasada.evaluate(async (studioId) => {
    const { access_token: token } = JSON.parse(localStorage.getItem('sb-portal-auth'));
    const r = await fetch('/api/public/reserva', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ accion: 'crear', studioId, sesionId: 'reformer-3', socioId: 'ana', email: 'ana@prueba.invalid', origen: 'app' }),
    });
    return { status: r.status, cuerpo: await r.json().catch(() => null) };
  }, S);
  console.log('   reserva directa: ' + JSON.stringify(intento));
  igual('3.ª Reformer: la API de reserva la rechaza', [intento.status, intento.cuerpo?.codigo], [400, 'bolsa-agotada']);
  igual('3.ª: la pantalla no la da por reservada', /Reserva confirmada/.test(await texto(atrasada)), false);
  igual('3.ª: sin fila', await filas('ana', 'reformer-3'), []);
  igual('3.ª: saldo sin tocar', await saldo('ana'), [0, 2]);

  await reservar(await ficha(ana, 'yoga-1'));
  await hasta('Yoga sale de la bolsa de suelo', () => filas('ana', 'yoga-1'), [['CONFIRMADA', 'g2']]);
  igual('saldo tras Yoga', await saldo('ana'), [0, 1]);

  await reservar(await ficha(bea, 'unica'));
  await hasta('Bea coge la única plaza', () => filas('bea', 'unica'), [['CONFIRMADA', 'g2']]);
  const llena = await ficha(ana, 'unica');
  await foto(llena, 'ultima-plaza-llena');
  await reservar(llena);
  await hasta('Ana queda en lista de espera', () => estados('ana', 'unica'), ['LISTA_ESPERA']);
  await foto(llena, 'en-espera');
  igual('en espera no gasta', await saldo('ana'), [0, 1]);

  const cancelaBea = await cancelarLaProxima(bea);
  await hasta('Bea cancela', () => estados('bea', 'unica'), ['CANCELADA']);
  await foto(cancelaBea, 'bea-cancela');
  await hasta('Bea recupera su sesión', () => saldo('bea'), [2, 2]);
  await hasta('Ana sube de la espera', () => filas('ana', 'unica'), [['CONFIRMADA', 'g2']]);
  igual('y gasta una sola', await saldo('ana'), [0, 0]);

  const cancelaAna = await cancelarLaProxima(ana);
  await hasta('Ana cancela Yoga', () => estados('ana', 'yoga-1'), ['CANCELADA']);
  await foto(cancelaAna, 'ana-cancela-yoga');
  await hasta('y la recupera en su bolsa', () => saldo('ana'), [0, 1]);

  await reservar(await ficha(ana, 'fuerza-1'));
  await hasta('Fuerza usa la recuperada', () => filas('ana', 'fuerza-1'), [['CONFIRMADA', 'g2']]);
  igual('saldo final', await saldo('ana'), [0, 0]);
  const sinSaldo = await ficha(ana, 'yoga-2');
  await sinSaldo.getByText(/Ya has usado las sesiones de tu bono/).first().waitFor();
  await foto(sinSaldo, 'sin-saldo-de-suelo');

  const historial = await ana('mis-reservas');
  await historial.getByRole('tab', { name: /Historial/ }).click();
  await historial.getByText(/Cancelada/i).first().waitFor();
  await foto(historial, 'historial');
  const bonos = await ana('bonos');
  await bonos.getByText('Yoga o Pilates Fuerza').first().waitFor();
  console.log('   pantalla de bonos: ' + (await texto(bonos)).slice(0, 500));
  await foto(bonos, 'saldo');

  // Fusión 4 (2 Yoga + 2 Fuerza): contra la API de reserva real, sin repetir el recorrido de pantalla de Mix 4.
  await ok(db.from('planes_tarifa').insert({
    id: 'fusion4', studio_id: S, nombre: 'Fusión 4', precio: 55, tipo: 'BONO', activo: true, sesiones: 4, validez_dias: 30,
    reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: ['yoga'] }, { id: 'g2', sesiones: 2, tipos: ['fuerza'] }],
  }));
  for (const t of ['yoga', 'fuerza']) await ok(db.from('plan_tipos_clase').insert({ studio_id: S, plan_id: 'fusion4', tipo_clase_id: t }));
  await ok(db.from('socios').insert({
    id: 'cris', studio_id: S, nombre: 'Cris', apellidos: 'Ficticia', email: 'cris@prueba.invalid', auth_user_id: await cuenta('cris@prueba.invalid'),
    aceptacion_fecha: new Date().toISOString(), aceptacion_firma: 'Ficticia', aceptacion_version: 'v1',
  }));
  await ok(db.from('suscripciones').insert({ id: 'sus-cris', studio_id: S, socio_id: 'cris', plan_id: 'fusion4', estado: 'ACTIVA', fecha_inicio: dia(0) }));
  for (const [id, tipo, d] of [['yoga-3', 'yoga', 10], ['fuerza-2', 'fuerza', 11]]) {
    await ok(db.from('sesiones').insert({ id, studio_id: S, tipo_clase_id: tipo, aforo_maximo: 10, inicio: `${dia(d)}T10:00:00Z`, fin: `${dia(d)}T10:50:00Z` }));
  }
  const { session: deCris } = await ok(cliente(ANON).auth.signInWithPassword({ email: 'cris@prueba.invalid', password: CLAVE }));
  const pide = async (sesionId) => {
    const r = await fetch(`${WEB}/api/public/reserva`, {
      method: 'POST',
      // Dirección propia: el límite de peticiones es por IP y el recorrido de Mix 4 ya ha gastado las suyas.
      headers: { 'content-type': 'application/json', authorization: `Bearer ${deCris.access_token}`, 'x-forwarded-for': '10.0.0.4' },
      body: JSON.stringify({ accion: 'crear', studioId: S, sesionId, socioId: 'cris', email: 'cris@prueba.invalid', origen: 'app' }),
    });
    const cuerpo = await r.json().catch(() => null);
    console.log(`   API cris ${sesionId} ${r.status} ${JSON.stringify(cuerpo).slice(0, 220)}`);
    return { status: r.status, codigo: cuerpo?.codigo ?? '' };
  };
  const noReformer = await pide('reformer-3');
  igual('Fusión 4 no paga Reformer', noReformer.status, 400);
  igual('y lo dice como algo que el bono no cubre', noReformer.codigo, /^(bono-no-cubre|sin-plan)$/);
  igual('sin fila ni gasto', [await filas('cris', 'reformer-3'), await saldo('cris')], [[], [2, 2]]);
  for (const s of ['yoga-1', 'yoga-2']) igual(`Fusión 4 reserva ${s}`, (await pide(s)).status, 200);
  igual('Yoga gastado, Fuerza intacta', await saldo('cris'), [0, 2]);
  const otroYoga = await pide('yoga-3');
  igual('3.er Yoga rechazado aunque quede Fuerza', [otroYoga.status, otroYoga.codigo], [400, 'bolsa-agotada']);
  igual('el 3.er Yoga no deja fila', await filas('cris', 'yoga-3'), []);
  for (const s of ['fuerza-1', 'fuerza-2']) igual(`Fusión 4 reserva ${s}`, (await pide(s)).status, 200);
  igual('saldo final de Fusión 4', await saldo('cris'), [0, 0]);
  igual('cada reserva sale de su grupo', [await filas('cris', 'yoga-1'), await filas('cris', 'fuerza-1')], [[['CONFIRMADA', 'g1']], [['CONFIRMADA', 'g2']]]);

  // Venta cerrada con una tienda abierta de antes: la pantalla sigue enseñando el bono, el servidor no lo vende.
  // La petición es la de la app (misma sesión, misma ruta). Se rechaza ANTES de llegar a Stripe.
  // Con una cuenta de cobro inventada: sin ella la hoja de compra solo dice que el estudio no tiene pagos. No se llega a pagar.
  await ok(db.from('studios').update({ stripe_account_id: 'acct_ficticia_ci' }).eq('id', S));
  const tienda = await ana('comprar');
  await tienda.getByText('Mix 4').first().waitFor();
  await tienda.route('**/api/public/studio-data', (r) => r.abort());
  const compradas = async () => [
    (await ok(db.from('recibos').select('id').eq('studio_id', S))).length,
    (await ok(db.from('suscripciones').select('id').eq('studio_id', S))).length,
  ];
  const antes = await compradas();
  await ok(db.from('studios').update({ bonos_combinados_venta_abierta: false }).eq('id', S));
  igual('la pantalla atrasada aún ofrece el bono', /Mix 4/.test(await texto(tienda)), true);
  await foto(tienda, 'venta-cerrada-pantalla-atrasada');
  // Al elegirlo, la app pregunta si se sigue vendiendo (base real): lo dice, no deja pagar y lo quita de la tienda.
  // La recarga de la tienda sigue cortada: el bono tiene que desaparecer aunque la copia esté atrasada.
  const comprarMix = tienda.getByRole('button', { name: /^Comprar por 69/ });
  await comprarMix.click();
  const hoja = tienda.getByRole('dialog', { name: 'Comprar Mix 4' });
  await hoja.getByRole('alert').filter({ hasText: 'Ya no está disponible.' }).waitFor();
  await foto(tienda, 'venta-cerrada-aviso');
  igual('venta cerrada: no hay botón de pagar', await hoja.getByRole('button', { name: /Continuar al pago|Intentar de nuevo/ }).count(), 0);
  await hoja.getByRole('button', { name: 'Entendido' }).click();
  await hasta('el bono sale de la tienda', () => comprarMix.count(), 0);
  await foto(tienda, 'venta-cerrada-sin-bono');
  igual('elegirlo no deja recibo ni bono nuevo', await compradas(), antes);
  const compra = await tienda.evaluate(async (studioId) => {
    const { access_token: token } = JSON.parse(localStorage.getItem('sb-portal-auth'));
    const r = await fetch('/api/public/checkout-embebido', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ studioId, planId: 'mix4', socioId: 'ana', socioEmail: 'ana@prueba.invalid' }),
    });
    return { status: r.status, cuerpo: await r.json().catch(() => null) };
  }, S);
  igual('venta cerrada: el servidor deniega la compra', [compra.status, compra.cuerpo?.error], [409, 'Ese plan ya no está disponible']);
  igual('y no deja recibo ni bono nuevo', await compradas(), antes);

  console.log('Filas finales de reservas:');
  console.table(await ok(db.from('reservas').select('socio_id, sesion_id, estado, bono_grupo_id').eq('studio_id', S).order('sesion_id')));
  console.log('TODO BIEN');
} catch (e) {
  console.log('PARO: ' + e.message.slice(0, 800));
  for (const [i, p] of paginas.slice(-2).entries()) {
    await foto(p, `fallo-${i}`).catch(() => {});
    console.log(`   en pantalla (${p.url()}): ${(await texto(p).catch(() => '')).slice(0, 900)}`);
  }
  process.exitCode = 1;
} finally {
  await navegador.close();
}
