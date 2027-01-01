import { test, expect, type Page } from '@playwright/test';
import { STRIPE_STUB } from './stripe-stub';
import { SLUG, SESION_ID, SOCIO_ID, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// ─────────────────────────────────────────────────────────────────────────────
// Una alumna que YA es del estudio no puede acabar en «¿Cómo te llamas?».
//
// `useSociaSession` daba la sesión por buena (`autenticado`) antes de que
// `/api/public/session` contestara si hay ficha. En ese hueco /reservar elegía
// el primer paso con `socia === null`, lo tomaba por una alumna nueva y se
// quedaba ahí: nada vuelve a decidir el paso cuando la ficha llega.
//
// El hueco suele durar milisegundos (en CI salía a ratos). Aquí la respuesta se
// RETIENE hasta que el horario está pintado, que es el peor orden posible.
// ─────────────────────────────────────────────────────────────────────────────

// La primera carga de /reservar en CI es larga; el límite no cambia lo que se comprueba.
test.describe.configure({ timeout: 180_000 });
test.use({ timezoneId: 'Europe/Madrid' });

/** Retiene `/api/public/session` hasta `soltar()`; `pedidas()` dice si llegó a salir. */
async function retenerFicha(page: Page) {
  let pedidas = 0;
  let soltar = () => {};
  const suelta = new Promise<void>((r) => { soltar = r; });
  await page.route((u) => u.pathname === '/api/public/session', async (r) => { pedidas += 1; await suelta; await r.fallback(); });
  return { soltar: () => soltar(), pedidas: () => pedidas };
}

/** Apunta si el título llega a pintarse aunque sea un instante. */
async function vigilar(page: Page, titulo: string) {
  await page.addInitScript((t) => {
    const w = window as unknown as { __visto: boolean };
    w.__visto = false;
    new MutationObserver(() => {
      if ([...document.querySelectorAll('h1, h2, h3')].some((h) => h.textContent?.trim() === t)) w.__visto = true;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, titulo);
  return () => page.evaluate(() => (window as unknown as { __visto: boolean }).__visto);
}

test('enlace directo a una clase: espera a la ficha y abre «Confirma tu plaza»', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const ficha = await retenerFicha(page);
  const vioRegistro = await vigilar(page, '¿Cómo te llamas?');

  await page.goto(`/reservar/${SLUG}?sesion=${SESION_ID}&directo=1`);
  // Este título solo sale con la clase ya cargada y la ficha sin contestar.
  await expect(page.getByRole('heading', { name: 'Comprobando tu cuenta…' })).toBeVisible({ timeout: 150_000 });
  expect(ficha.pedidas()).toBeGreaterThan(0);
  ficha.soltar();

  await expect(page.getByRole('heading', { name: 'Confirma tu plaza' })).toBeVisible({ timeout: 30_000 });
  expect(await vioRegistro(), 'se le pidió el nombre a quien ya es alumna').toBe(false);
});

const DIRECTO = `/reservar/${SLUG}?sesion=${SESION_ID}&directo=1`;
const titulo = (page: Page, t: string) => page.getByRole('heading', { name: t });
/** Otra pestaña entra como Berta: auth-js lo reparte por este canal. */
async function entrarEnOtraPestana(page: Page, quien = usuario('auth-b', 'berta@example.com'), token = 'e2e-token-b') {
  await page.evaluate(({ user, token }) => {
    const session = { access_token: token, refresh_token: 'e2e-refresh-b', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user };
    localStorage.setItem('sb-portal-auth', JSON.stringify(session));
    new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_IN', session });
  }, { user: quien, token });
}
const usuario = (id: string, email: string) => ({ id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });

test('entrar con contraseña a mitad de reservar: ni el nombre ni el contrato que ya aceptó', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true, sinSesion: true });
  // Como el servidor: su ficha solo viaja con su sesión. Y aquí tarda, que es cuando se quedaba en el contrato.
  await page.route('**/api/public/studio-data', async (r) => {
    const conSesion = !!r.request().headers()['authorization'];
    if (conSesion) await new Promise((ok) => setTimeout(ok, 800));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(conSesion ? fixtureSociaLista() : { ...fixtureSociaLista(), socia: null }) });
  });
  let entradas = 0;
  await page.route('**/auth/v1/token**', (r) => {
    if (r.request().method() === 'POST') entradas += 1;
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify({ access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user: usuario('auth-e2e', 'socia-e2e@test.com') }),
    });
  });
  const ficha = await retenerFicha(page);
  const vioRegistro = await vigilar(page, '¿Cómo te llamas?');

  await page.goto(DIRECTO);
  await expect(titulo(page, 'Entra para reservar')).toBeVisible({ timeout: 150_000 });
  await page.getByPlaceholder(/tu email/i).fill('socia-e2e@test.com');
  await page.getByPlaceholder(/contraseña/i).fill('clave-de-prueba-e2e');
  await page.getByRole('button', { name: /iniciar sesión/i }).dblclick();
  await expect.poll(ficha.pedidas, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
  ficha.soltar();

  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 30_000 });
  expect(await vioRegistro(), 'se le pidió el nombre a quien ya es alumna').toBe(false);
  expect(entradas, 'el doble clic entró dos veces').toBe(1);
});

// El 401 sin código es lo que contesta el servidor cuando no ha podido preguntar por la sesión.
for (const estado of [500, 401]) test(`si no se puede comprobar la cuenta (${estado}), se dice; al reintentar sigue donde iba, y el doble clic reserva una vez`, async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  let falla = true;
  let fallos = 0;
  await page.route((u) => u.pathname === '/api/public/session', (r) => {
    if (!falla) return r.fallback();
    fallos += 1;
    return r.fulfill({ status: estado, contentType: 'application/json', body: JSON.stringify({ error: 'No se ha podido iniciar sesión.' }) });
  });
  let reservas = 0;
  await page.route('**/api/public/reserva', async (r) => {
    reservas += 1;
    await new Promise((ok) => setTimeout(ok, 500));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, estado: 'CONFIRMADA' }) });
  });
  const vioRegistro = await vigilar(page, '¿Cómo te llamas?');

  await page.goto(DIRECTO);
  await expect(page.getByText(/No hemos podido comprobar tu cuenta/)).toBeVisible({ timeout: 150_000 });
  expect(fallos).toBeGreaterThan(0);
  expect(await vioRegistro(), 'un fallo del servidor no es «eres nueva»').toBe(false);

  falla = false;
  await page.getByRole('button', { name: 'Volver a las clases' }).click();
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Confirmar reserva' }).dblclick();
  await expect.poll(() => reservas).toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
  expect(reservas, 'el doble clic reservó dos veces').toBe(1);
});

test('cambio de cuenta con la primera respuesta en vuelo: manda la última cuenta', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  let soltarA = () => {};
  const sueltaA = new Promise<void>((ok) => { soltarA = ok; });
  const pedidas: string[] = [];
  await page.route((u) => u.pathname === '/api/public/session', async (r) => {
    const esB = r.request().headers()['authorization'] === 'Bearer e2e-token-b';
    pedidas.push(esB ? 'B' : 'A');
    if (!esB) await sueltaA;
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(esB
      ? { socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }
      : { socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) });
  });
  const base = fixtureSociaLista();
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(
    r.request().headers()['authorization'] === 'Bearer e2e-token-b'
      ? { ...base, socia: { ...base.socia, socio: { ...base.socia.socio, id: 'socio-b', studioId: STUDIO_ID, nombre: 'Berta Otra', email: 'berta@example.com' } } }
      : base) }));

  await page.goto(DIRECTO);
  await expect(titulo(page, 'Comprobando tu cuenta…')).toBeVisible({ timeout: 150_000 });
  expect(pedidas).toContain('A');
  await entrarEnOtraPestana(page);

  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible();
  soltarA();
  await page.waitForTimeout(1_000);
  expect(pedidas).toContain('B');
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible();
  await expect(page.getByText(/Ana Test/)).toHaveCount(0);
});

test('sin sesión, el enlace directo sigue llevando a entrar', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true, sinSesion: true });
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...fixtureSociaLista(), socia: null }) }));
  await page.goto(DIRECTO);
  await expect(titulo(page, 'Entra para reservar')).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText(/No hemos podido comprobar tu cuenta/)).toHaveCount(0);
});

/** Lo que hace falta para que a una invitada se le ofrezca pagar sin entrar; con sesión, Ana tiene bono. */
async function claseDePagoYBono(page: Page) {
  const base = fixtureSociaLista();
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    ...base,
    studio: { ...base.studio, stripeAccountId: 'acct_e2e' },
    planesTarifa: [
      { id: 'p-suelta', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', precio: 15, sesiones: 1, activo: true },
      { id: 'p-bono', studioId: STUDIO_ID, nombre: 'Bono 10', tipo: 'BONO', precio: 90, sesiones: 10, activo: true },
    ],
    // Como el servidor: su ficha solo viaja con su sesión.
    socia: !r.request().headers()['authorization'] ? null : { ...base.socia, suscripciones: [{ id: 'sus-1', studioId: STUDIO_ID, socioId: SOCIO_ID, planId: 'p-bono', estado: 'ACTIVA', fechaInicio: '2026-08-01', fechaFin: null, sesionesRestantes: 5, stripeSubscriptionId: null }] },
  }) }));
}

test('tocar una clase de pago antes de que llegue la ficha: con bono no se le cobra como invitada', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  await claseDePagoYBono(page);
  const ficha = await retenerFicha(page);
  const vioPago = await vigilar(page, 'Tus datos');

  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click({ timeout: 150_000 });
  await expect(titulo(page, 'Comprobando tu cuenta…')).toBeVisible({ timeout: 30_000 });
  expect(ficha.pedidas()).toBeGreaterThan(0);
  ficha.soltar();

  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 30_000 });
  expect(await vioPago(), 'se le ofreció pagar como invitada').toBe(false);
});

test('dos cargas de datos cruzadas al cambiar de cuenta: la tardía de la anterior no pisa la ficha de la nueva', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const base = fixtureSociaLista();
  const esDeB = (cabeceras: Record<string, string>) => cabeceras['authorization'] === 'Bearer e2e-token-b';
  let sesionesDeB = 0;
  await page.route((u) => u.pathname === '/api/public/session', async (r) => {
    const b = esDeB(r.request().headers());
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b
      ? { socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }
      : { socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) });
    if (b) sesionesDeB += 1;
  });
  let soltarA = () => {};
  const sueltaA = new Promise<void>((ok) => { soltarA = ok; });
  let deA = 0; let deB = 0; let tardiasDeA = 0;
  await page.route('**/api/public/studio-data', async (r) => {
    const b = esDeB(r.request().headers());
    if (b) deB += 1; else deA += 1;
    // La primera de Ana pinta la página; las siguientes (al saber quién es) se quedan en vuelo.
    const tarde = !b && deA > 1;
    if (tarde) await sueltaA;
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b
      ? { ...base, socia: { ...base.socia, socio: { ...base.socia.socio, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' } } }
      : base) });
    if (tarde) tardiasDeA += 1;
  });
  let reservas = 0;
  await page.route('**/api/public/reserva', (r) => { reservas += 1; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, estado: 'CONFIRMADA' }) }); });

  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await expect(page.getByRole('button', { name: /Reformer a las 10:00/ })).toBeVisible({ timeout: 150_000 });
  await expect.poll(() => deA, { timeout: 30_000 }).toBeGreaterThan(1);
  await entrarEnOtraPestana(page);
  await expect.poll(() => deB, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => sesionesDeB, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  soltarA();
  await expect.poll(() => tardiasDeA, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);

  // Con la ficha de Ana encima, Berta no tendría la suya y se le pediría aceptar otra vez el contrato.
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await page.getByRole('button', { name: /^Reservar$/ }).last().click();
  await expect.poll(() => reservas, { timeout: 30_000 }).toBe(1);
  await expect(page.getByRole('heading', { name: 'Acepta los términos' })).toHaveCount(0);
});

test('iba a pagar como invitada y entra en otra pestaña: se vuelve a decidir y usa su bono', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true, sinSesion: true });
  await claseDePagoYBono(page);

  await page.goto(DIRECTO);
  await expect(titulo(page, 'Tus datos')).toBeVisible({ timeout: 150_000 });
  await entrarEnOtraPestana(page, usuario('auth-e2e', 'socia-e2e@test.com'), 'e2e-fake-token');

  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 30_000 });
  await expect(titulo(page, 'Tus datos')).toHaveCount(0);
});

// Un dispositivo compartido: Ana está pagando, se cierra su sesión y lo coge Berta.
for (const [caso, tardio] of [['pago preparado, y recarga', false], ['cobro creándose, sin recargar', true]] as const) {
  test(`cierre de sesión en pleno pago (${caso}): nada de Ana queda para Berta`, async ({ page }) => {
    await sembrarSociaLista(page, { relojMadrid: true });
    const base = fixtureSociaLista();
    const ana = { ...base.socia.socio, telefono: '+34 611 111 111' };
    await page.route('**/api/public/studio-data', (r) => {
      const quien = r.request().headers()['authorization'];
      const socio = quien === 'Bearer e2e-token-b' ? { ...ana, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com', telefono: '+34 622 222 222' } : quien ? ana : null;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        ...base, studio: { ...base.studio, stripeAccountId: 'acct_e2e' },
        planesTarifa: [{ id: 'p-prueba', studioId: STUDIO_ID, nombre: 'Tu primera clase', tipo: 'PUNTUAL', precio: 10, sesiones: 1, activo: true, esPrueba: true }],
        socia: socio && { ...base.socia, socio },
      }) });
    });
    await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.request().headers()['authorization'] === 'Bearer e2e-token-b'
      ? { socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }
      : { socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) }));
    let soltarCobro = () => {};
    const cobro = new Promise<void>((ok) => { soltarCobro = ok; });
    const cobros: Record<string, unknown>[] = [];
    let cobrosContestados = 0;
    await page.route('**/api/public/checkout-embebido', async (r) => {
      cobros.push(r.request().postDataJSON() as Record<string, unknown>);
      if (tardio) await cobro;
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clientSecret: 'pi_deAna_secret_deAna', total: 10 }) });
      cobrosContestados += 1;
    });
    // Todo lo que podría delatar a Ana: texto, campos, dirección y almacenamiento.
    const rastro = () => page.evaluate(() => [
      document.body.innerText, location.href,
      ...[...document.querySelectorAll('input')].map((i) => i.value),
      JSON.stringify({ ...sessionStorage }), JSON.stringify({ ...localStorage }),
    ].join('\n'));
    const DE_ANA = /Ana Test|socia-e2e@test\.com|611 ?111 ?111|pi_deAna/;

    await page.goto(`/reservar/${SLUG}?tab=clases&prueba=1&sesion=${SESION_ID}&directo=1`);
    await expect(page.getByPlaceholder('Email')).toHaveValue('socia-e2e@test.com', { timeout: 150_000 });
    await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect.poll(() => cobros.length, { timeout: 30_000 }).toBe(1);
    if (!tardio) await expect.poll(() => new URL(page.url()).searchParams.get('paso'), { timeout: 30_000 }).toBe('pago');

    await page.evaluate(() => {
      localStorage.removeItem('sb-portal-auth');
      new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_OUT', session: null });
    });
    await expect.poll(rastro, { timeout: 30_000 }).not.toMatch(DE_ANA);
    soltarCobro();
    await expect.poll(() => cobrosContestados, { timeout: 30_000 }).toBe(1);
    await page.waitForTimeout(500);
    expect(await rastro()).not.toMatch(DE_ANA);
    expect(new URL(page.url()).searchParams.get('paso')).not.toBe('pago');

    if (!tardio) {
      // Sin quitar la siembra, recargar volvería a entrar como Ana.
      await page.addInitScript(() => localStorage.removeItem('sb-portal-auth'));
      await page.reload();
    }
    await expect(page.getByPlaceholder('Email')).toHaveValue('', { timeout: 150_000 });
    expect(await rastro()).not.toMatch(DE_ANA);

    await entrarEnOtraPestana(page);
    await expect(page.getByPlaceholder('Email')).toHaveValue('berta@example.com', { timeout: 30_000 });
    expect(await rastro()).not.toMatch(DE_ANA);
    await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect.poll(() => cobros.length, { timeout: 30_000 }).toBe(2);
    // El cobro de Berta es suyo y no arrastra el PaymentIntent de Ana.
    expect(cobros[1]).toMatchObject({ socioEmail: 'berta@example.com' });
    expect(JSON.stringify(cobros[1])).not.toMatch(DE_ANA);
  });
}

test('Ana confirma, y antes de que termine su alta entra Berta: no se reserva nada a nombre de Berta', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const base = fixtureSociaLista();
  // Ana es nueva en el estudio; Berta ya es alumna.
  const esB = (h: Record<string, string>) => h['authorization'] === 'Bearer e2e-token-b';
  await page.route((u) => u.pathname === '/api/public/session', (r) => (esB(r.request().headers())
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }) })
    : r.fulfill({ status: 404, contentType: 'application/json', body: '{}' })));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    ...base, socia: esB(r.request().headers()) ? { ...base.socia, socio: { ...base.socia.socio, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' } } : null,
  }) }));
  let soltarAlta = () => {};
  const alta = new Promise<void>((ok) => { soltarAlta = ok; });
  let altas = 0; let altasContestadas = 0; let reservas = 0;
  await page.route('**/api/public/socio', async (r) => {
    altas += 1;
    await alta;
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    altasContestadas += 1;
  });
  await page.route('**/api/public/reserva', (r) => { reservas += 1; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, estado: 'CONFIRMADA' }) }); });

  await page.goto(DIRECTO);
  await page.getByPlaceholder(/tu nombre completo/i).fill('Ana Nueva', { timeout: 150_000 });
  await page.getByPlaceholder(/tu teléfono/i).fill('+34 600 111 222');
  await page.getByRole('button', { name: /^continuar/i }).click();
  await page.getByRole('checkbox', { name: /términos de servicio/ }).check();
  await page.getByRole('button', { name: /aceptar y continuar/i }).click();
  await page.getByRole('button', { name: /confirmar reserva/i }).click();
  await expect.poll(() => altas, { timeout: 30_000 }).toBe(1);

  await entrarEnOtraPestana(page);
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 30_000 });
  soltarAlta();
  await expect.poll(() => altasContestadas, { timeout: 30_000 }).toBe(1);
  await page.waitForTimeout(1_500);
  expect(reservas, 'la confirmación de Ana reservó como Berta').toBe(0);
});

test('la sesión cambia sin que esta pestaña se entere: confirmar no reserva como la otra persona', async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const base = fixtureSociaLista();
  const esB = (h: Record<string, string>) => h['authorization'] === 'Bearer e2e-token-b';
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(esB(r.request().headers())
    ? { socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }
    : { socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) }));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(esB(r.request().headers())
    ? { ...base, socia: { ...base.socia, socio: { ...base.socia.socio, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' } } } : base) }));
  // Como la puerta del servidor (lib/auth/cuenta-prevista.test.ts): la pantalla y el token tienen que ser de la misma.
  const recibidas: { prevista?: string; token?: string }[] = []; let aceptadas = 0;
  await page.route('**/api/public/reserva', (r) => {
    const h = r.request().headers();
    recibidas.push({ prevista: h['x-cuenta-prevista'], token: h['authorization'] });
    const duena = esB(h) ? 'auth-b' : 'auth-e2e';
    if (h['x-cuenta-prevista'] && h['x-cuenta-prevista'] !== duena) return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'No autorizado' }) });
    aceptadas += 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, estado: 'CONFIRMADA' }) });
  });

  const coberturas: { prevista?: string; token?: string }[] = [];
  await page.route('**/api/public/cobertura-reserva**', (r) => {
    coberturas.push({ prevista: r.request().headers()['x-cuenta-prevista'], token: r.request().headers()['authorization'] });
    return r.fallback();
  });

  await page.goto(DIRECTO);
  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole('button', { name: 'Confirmar reserva' })).toBeEnabled({ timeout: 30_000 });
  // Safari antiguo o una pestaña congelada: el almacén cambia y no llega ningún aviso.
  await page.evaluate((user) => localStorage.setItem('sb-portal-auth', JSON.stringify({
    access_token: 'e2e-token-b', refresh_token: 'e2e-refresh-b', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user,
  })), usuario('auth-b', 'berta@example.com'));
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();

  // Y la pantalla deja de ser la de Ana.
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Ana Test/)).toHaveCount(0);
  await page.waitForTimeout(1_000);
  expect(aceptadas, 'se reservó como Berta').toBe(0);
  // Al confirmar se pregunta antes la cobertura: salió con el token de Berta y dijo que la pantalla era de Ana.
  expect(coberturas).toContainEqual({ prevista: 'auth-e2e', token: 'Bearer e2e-token-b' });
  // Y si la reserva llegó a salir, también.
  for (const p of recibidas) expect(p).toEqual({ prevista: 'auth-e2e', token: 'Bearer e2e-token-b' });
});

// Medido por el laboratorio con Stripe de prueba: el aviso entre pestañas llega a veces ANTES de que
// en esta se vea el almacén cambiado. Aquí se separan 400 ms, y lo hace una segunda pestaña de verdad.
test('los avisos de otra pestaña se adelantan al almacén: ni se queda Ana al salir, ni falta Berta al entrar', async ({ page, context }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const base = fixtureSociaLista();
  const esB = (h: Record<string, string>) => h['authorization'] === 'Bearer e2e-token-b';
  let cerrada = false; let trasCerrar = 0;
  await page.route((u) => u.pathname === '/api/public/session', (r) => {
    if (esB(r.request().headers())) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }) });
    if (!cerrada) return r.fallback();
    trasCerrar += 1;
    return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'No autorizado' }) });
  });
  // La sesión de Ana ya no existe para GoTrue.
  await page.route('**/auth/v1/user**', (r) => r.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }) }));
  await page.route('**/api/public/studio-data', (r) => {
    const h = r.request().headers();
    const socia = esB(h) ? { ...base.socia, socio: { ...base.socia.socio, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' } } : h['authorization'] && !cerrada ? base.socia : null;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...base, socia }) });
  });

  await page.goto(DIRECTO);
  await expect(titulo(page, 'Confirma tu plaza')).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText(/Ana Test/).first()).toBeVisible();

  const otra = await context.newPage();
  await otra.goto('/robots.txt');
  cerrada = true;
  await otra.evaluate(() => new Promise<void>((ok) => {
    new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_OUT', session: null });
    setTimeout(() => { localStorage.removeItem('sb-portal-auth'); ok(); }, 400);
  }));
  await expect(page.getByText(/Ana Test/)).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(1_000);
  await expect(page.getByText(/Ana Test/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('ps_portal_socia'))).toBeNull();
  expect(trasCerrar, 'tenía que haberse preguntado con la sesión ya cerrada: si no, no es el orden malo').toBeGreaterThan(0);

  await otra.evaluate((user) => new Promise<void>((ok) => {
    const session = { access_token: 'e2e-token-b', refresh_token: 'e2e-refresh-b', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user };
    new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_IN', session });
    setTimeout(() => { localStorage.setItem('sb-portal-auth', JSON.stringify(session)); ok(); }, 400);
  }), usuario('auth-b', 'berta@example.com'));
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Ana Test/)).toHaveCount(0);
});

test('cierra sesión mientras el banco decide: Berta no ve nada de ese pago; Ana, al volver, que lo compruebe', async ({ page, context }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const base = fixtureSociaLista();
  const socio = { ...base.socia.socio, telefono: '+34 611 111 111' };
  const esB = (h: Record<string, string>) => h['authorization'] === 'Bearer e2e-token-b';
  await page.route('**/js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.addInitScript(() => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = 'pending'; });
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(esB(r.request().headers())
    ? { socioId: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' }
    : { socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) }));
  await page.route('**/api/public/studio-data', (r) => {
    const h = r.request().headers();
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ...base, studio: { ...base.studio, stripeAccountId: 'acct_e2e' },
      planesTarifa: [{ id: 'p-prueba', studioId: STUDIO_ID, nombre: 'Tu primera clase', tipo: 'PUNTUAL', precio: 10, sesiones: 1, activo: true, esPrueba: true }],
      socia: h['authorization'] ? { ...base.socia, socio: esB(h) ? { ...socio, id: 'socio-b', nombre: 'Berta Otra', email: 'berta@example.com' } : socio } : null,
    }) });
  });
  await page.route('**/api/public/checkout-embebido', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clientSecret: 'pi_deAna_secret_deAna', total: 10 }) }));
  const aviso = page.getByText(/Empezaste un pago/);

  await page.goto(`/reservar/${SLUG}?tab=clases&prueba=1&sesion=${SESION_ID}&directo=1`);
  await expect(page.getByPlaceholder('Email')).toHaveValue('socia-e2e@test.com', { timeout: 150_000 });
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();
  await page.getByRole('button', { name: /Pagar 10 € y reservar/ }).click({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_LLAMADAS?: number }).__TENTARE_CONFIRM_LLAMADAS ?? 0), { timeout: 30_000 }).toBe(1);

  const otra = await context.newPage();
  await otra.goto('/robots.txt');
  const enLaOtra = (event: string, session: unknown) => otra.evaluate(({ event, session }) => {
    if (session) localStorage.setItem('sb-portal-auth', JSON.stringify(session)); else localStorage.removeItem('sb-portal-auth');
    new BroadcastChannel('sb-portal-auth').postMessage({ event, session });
  }, { event, session });
  const sesion = (token: string, user: unknown) => ({ access_token: token, refresh_token: 'e2e-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user });

  await enLaOtra('SIGNED_OUT', null);
  await expect(page.getByRole('button', { name: /Pagar 10 € y reservar/ })).toHaveCount(0, { timeout: 30_000 });
  await enLaOtra('SIGNED_IN', sesion('e2e-token-b', usuario('auth-b', 'berta@example.com')));
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  await expect(aviso).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/Ana Test|socia-e2e@test\.com|pi_deAna|auth-e2e/);

  await enLaOtra('SIGNED_IN', sesion('e2e-fake-token', usuario('auth-e2e', 'socia-e2e@test.com')));
  await expect(aviso).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Ver mis reservas' }).click();
  await expect(page.getByText('No tienes reservas próximas')).toBeVisible({ timeout: 15_000 });

  // Y la vuelta de Stripe, abierta por quien no pagó: ni «pago recibido» ni nada.
  await enLaOtra('SIGNED_IN', sesion('e2e-token-b', usuario('auth-b', 'berta@example.com')));
  await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 30_000 });
  await page.addInitScript((s) => localStorage.setItem('sb-portal-auth', JSON.stringify(s)), sesion('e2e-token-b', usuario('auth-b', 'berta@example.com')));
  for (const vuelta of ['compra=ok', 'tentare_pago=retorno&payment_intent_client_secret=pi_deAna_secret_deAna']) {
    await page.goto(`/reservar/${SLUG}?tab=clases&${vuelta}`);
    await expect(page.getByText(/Berta Otra/).first()).toBeVisible({ timeout: 150_000 });
    await expect.poll(() => page.url(), { timeout: 30_000 }).not.toMatch(/compra=|tentare_pago|client_secret/);
    await page.waitForTimeout(500);
    await expect(page.getByText(/Pago recibido|confirmado el pago con tu banco|Empezaste un pago/)).toHaveCount(0);
  }

  // Quien pagó sí lo ve al volver; y al cerrarlo no le sale después que quizá no pagó.
  await page.addInitScript((s) => localStorage.setItem('sb-portal-auth', JSON.stringify(s)), sesion('e2e-fake-token', usuario('auth-e2e', 'socia-e2e@test.com')));
  await page.goto(`/reservar/${SLUG}?tab=clases&compra=ok`);
  await expect(page.getByText(/Pago recibido/)).toBeVisible({ timeout: 150_000 });
  await page.getByRole('button', { name: 'Cerrar aviso' }).click();
  await page.waitForTimeout(500);
  await expect(page.getByText(/Pago recibido|Empezaste un pago/)).toHaveCount(0);
});

// Con la red congelada, el cierre esperaba al servidor (o a renovar la sesión caducada): quien había salido seguía a la
// vista, y al soltarse la petición podía irse con ella la sesión de quien hubiera entrado después (lib/db/cerrar-aqui.ts).
for (const caducada of [false, true]) test(`cerrar sesión${caducada ? ' ya caducada' : ''} con el servidor sin contestar: se va en el acto, y no echa a quien entra después`, async ({ page }) => {
  await sembrarSociaLista(page, { relojMadrid: true });
  const pedidas: string[] = [];
  let soltar = () => {};
  const suelta = new Promise<void>((r) => { soltar = r; });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  for (const [ruta, estado, cuerpo] of [['logout', 204, ''], ['token', 400, JSON.stringify({ code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' })]] as const) {
    await page.route(`**/auth/v1/${ruta}**`, async (r) => {
      // La consulta previa del navegador (otro origen) se contesta: lo que se congela es la petición.
      if (r.request().method() === 'POST') { pedidas.push(ruta); await suelta; }
      await r.fulfill({ status: r.request().method() === 'POST' ? estado : 204, headers: cors, contentType: 'application/json', body: cuerpo }).catch(() => {});
    });
  }
  const guardada = () => page.evaluate(() => (JSON.parse(localStorage.getItem('sb-portal-auth') ?? 'null') as { user?: { id?: string } } | null)?.user?.id ?? null);

  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.getByRole('button', { name: /^Tu cuenta/ }).click();
  const salir = page.getByRole('button', { name: 'Cerrar sesión' });
  await expect(salir).toBeVisible({ timeout: 150_000 });
  if (caducada) await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('sb-portal-auth')!) as Record<string, unknown>;
    localStorage.setItem('sb-portal-auth', JSON.stringify({ ...s, expires_at: 1000 }));
  });
  await salir.click();
  await expect(page.getByRole('button', { name: 'Acceder' })).toBeVisible({ timeout: 8_000 });
  expect(await guardada()).toBeNull();
  await expect.poll(() => pedidas, 'el servidor también tiene que cerrar la suya').toContain(caducada ? 'token' : 'logout');

  await entrarEnOtraPestana(page);
  expect(await guardada()).toBe('auth-b');
  soltar();
  await page.waitForTimeout(1_000);
  expect(await guardada(), 'el cierre anterior ha borrado la sesión siguiente').toBe('auth-b');
});
