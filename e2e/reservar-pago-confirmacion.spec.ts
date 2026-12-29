import { STRIPE_STUB } from './stripe-stub';
import { test, expect, type Page } from '@playwright/test';
import { contarGoogleFonts } from './letras-sin-google';

// RES-7-f: la hora de una clase se enseña en la zona del ESTUDIO, no en la del
// navegador. Los fixtures llevan la hora sin zona («10:00» del navegador), así que
// el navegador va en Madrid (como en el resto de specs que miran horas) y el reloj
// simulado lleva su offset explícito: sin él lo interpretaba el runner, y en CI
// (UTC) «las 8:00» eran las 10:00 de Madrid.
test.use({ timezoneId: 'Europe/Madrid' });

// ─────────────────────────────────────────────────────────────────────────────
// P1-3 — confirmación REAL de la reserva tras «pagar y reservar sin login»
// (Modo A). Tras confirmar el PaymentIntent, la reserva la crea el WEBHOOK:
// el paso 'done' hace polling a /api/public/estado-pago y solo dice «tu plaza
// está confirmada» cuando el servidor lo confirma. Tests obligatorios del
// fundador que cubre: «pago exitoso pero webhook retrasado → no generar
// estados inconsistentes» y «pago fallido → no crear una reserva confirmada».
//
// Cómo se llega a 'done' sin Stripe real (límite de entorno de siempre): se
// sirve un STUB de Stripe.js por page.route — implementa lo mínimo que
// @stripe/react-stripe-js exige (elements/create/mount/on('ready')) y un
// confirmPayment que resuelve `succeeded`. Así el flujo recorre el MISMO
// código de la página (pagar → onExito → handlePagoExitoso → 'done' →
// polling), no un estado forzado por dentro.
//
// ⚠️ Mismo criterio que reservar-pagar-sin-cuenta.spec.ts: contador de
// peticiones SIEMPRE — un polling que no llega a preguntar nada dejaría
// estos tests en verde sin probar nada ([[test-4xx-necesita-contador-de-intentos]]).
// ─────────────────────────────────────────────────────────────────────────────

test.setTimeout(180_000);

const SLUG = 'tentare';
const STUDIO_ID = 'studio-test';
const AHORA = '2026-08-12T08:00:00';
const SESION_ID = 'ses-puntual';
const CLIENT_SECRET = 'pi_3QeXaMPLe000000000000_secret_ExAmPle0000000000000000';

function fixtureClaseConPlanPuntual() {
  return {
    studio: {
      id: STUDIO_ID, nombre: 'Estudio Alma', slug: SLUG, ciudad: 'Marbella',
      direccion: 'Calle Larios 1', email: 'hola@alma.es', telefono: '+34 600 111 222',
      cancelacionVentanaHoras: 12,
      reservaExigirPlan: true,
      stripeAccountId: 'acct_e2e_dummy',
    },
    tiposClase: [{ id: 'tc-r', studioId: STUDIO_ID, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }],
    salas: [{ id: 'sala-1', studioId: STUDIO_ID, nombre: 'Sala 1', capacidad: 10 }],
    instructores: [{ id: 'ins-1', studioId: STUDIO_ID, nombre: 'Ana', rol: 'INSTRUCTOR' }],
    spots: [],
    planesTarifa: [
      { id: 'plan-suelto', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', precio: 18, sesiones: 1, activo: true },
    ],
    sesiones: [{
      id: SESION_ID, studioId: STUDIO_ID, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1',
      inicio: '2026-08-12T10:00:00', fin: '2026-08-12T10:50:00', aforoMaximo: 10, cancelada: false,
    }],
    videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [],
    achievementDefinitions: [], challengeDefinitions: [], citasServicios: [], citasDisponibilidad: [],
    aforoReservas: [],
    socia: null,
  };
}

// Stub mínimo de Stripe.js. `isStripe` de @stripe/react-stripe-js exige
// elements/createToken/createPaymentMethod/confirmCardPayment como funciones;
// el PaymentElement necesita create → mount → on('ready') para que la página
// habilite el botón de pagar; y confirmPayment devuelve `succeeded`, que es
// el disparo real de onExito → handlePagoExitoso.
// El stub vive en `e2e/stripe-stub.ts`: lo usa también
// `checkout-casilla-legal.spec.ts`, y dos copias divergirían.


async function pulsarPagar(page: Page, modoConfirm: 'succeeded' | 'throw' | 'reject' | 'pending' | 'ya-confirmado' = 'succeeded', query = '', sinPulsar = false) {
  await page.addInitScript((m) => { (window as unknown as Record<string, string>).__TENTARE_CONFIRM = m; }, modoConfirm);
  await page.clock.install({ time: new Date(`${AHORA}+02:00`) });
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: STUDIO_ID }) }));
  // El enlace mágico post-pago (signInWithOtp) — mock neutro, no se prueba aquí.
  await page.route('**/auth/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({}) }));
  await page.route('**/api/theme**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }) }));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureClaseConPlanPuntual()) }));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'sin sesión' }) }));
  await page.route('https://js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.route('**/api/public/checkout-embebido', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clientSecret: CLIENT_SECRET }) }));

  for (let intento = 0; intento < 3; intento++) {
    await page.goto(`/reservar/${SLUG}?tab=clases${query}`);
    if (await page.locator('#horario').waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)) break;
  }
  // Petición explícita del fundador (2026-08-30, "no quiero que se coma 3
  // pantallas seguidas"): una invitada sin sesión salta la ficha de detalle
  // — un tap en la tarjeta llama a `onReservar` directo, así que este gate
  // (reservaExigirPlan + plan puntual + stripeAccountId) aterriza
  // directamente en 'datos', sin el botón "Reservar" intermedio de la ficha.
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();

  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  // Diseño "Tentare Portal Reservas": un solo campo "Nombre y apellido".
  await page.getByPlaceholder('Nombre y apellido').fill('Marta Ruiz');
  await page.getByPlaceholder('Email').fill('marta.ruiz@example.com');
  await page.getByPlaceholder('Móvil').fill('+34 600 123 456');
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();

  const botonPagar = page.getByRole('button', { name: 'Pagar 18 € y reservar' });
  await expect(botonPagar).toBeEnabled({ timeout: 20_000 });
  if (!sinPulsar) await botonPagar.click();
  return botonPagar;
}

// Solo llega hasta pulsar «Pagar». Separado de `pagarHastaDone` porque los
// caminos de FALLO nunca alcanzan el paso 'done' — esperar su ancla ahí sería
// un test que no puede pasar por construcción.
async function pagarHastaDone(page: Page, modoConfirm: 'succeeded' | 'throw' | 'reject' | 'pending' = 'succeeded') {
  await pulsarPagar(page, modoConfirm);
  // Ancla ESTABLE del paso 'done' (existe en todos los estados de
  // confirmación): el título cambia con el polling, esto no.
  await expect(page.getByText('Tus clases y tus bonos están en tu portal', { exact: false })).toBeVisible({ timeout: 20_000 });
}

test('webhook retrasado: confirmando → confirmada con los datos REALES, tras ≥2 polls', async ({ page }) => {
  let polls = 0;
  await page.route('**/api/public/estado-pago**', (r) => {
    polls += 1;
    const body = polls <= 3
      ? { estado: 'en_proceso' }
      : { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  // Registrado ANTES de llegar a 'done': el primer poll sale ~1s después de
  // entrar y no se puede perder. La identidad viaja completa: el PI derivado
  // del clientSecret y el email del paso 'datos'.
  const reqPromise = page.waitForRequest((rq) =>
    rq.url().includes('/api/public/estado-pago') &&
    rq.url().includes('pi=pi_3QeXaMPLe000000000000') &&
    rq.url().includes(encodeURIComponent('marta.ruiz@example.com')),
    { timeout: 60_000 });

  await pagarHastaDone(page);

  // Mientras el servidor dice 'en_proceso', el copy es el honesto de siempre —
  // jamás «confirmada» por adelantado.
  await expect(page.getByText('Estamos confirmando tu plaza', { exact: false })).toBeVisible();
  await expect(page.getByText('¡Plaza confirmada!')).not.toBeVisible();

  const req = await reqPromise;
  expect(req.url()).toContain(`studioId=${STUDIO_ID}`);

  // Confirmación REAL: llega tras el 4º poll, con la clase que devolvió el
  // servidor. El backoff existe de verdad: hubo al menos 2 polls «en_proceso»
  // antes de confirmar.
  await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Tu plaza está confirmada', { exact: false })).toBeVisible();
  expect(polls, 'la confirmación no puede llegar sin haber preguntado varias veces').toBeGreaterThanOrEqual(4);

  // Con plaza confirmada aparece el bloque de calendario (antes no: no se
  // ofrece guardar en el calendario una plaza que no consta).
  await expect(page.getByText('Añadir a tu calendario')).toBeVisible();
});

test('el webhook nunca confirma: agotado el techo → copy de «tardando», JAMÁS «confirmada»', async ({ page }) => {
  let polls = 0;
  await page.route('**/api/public/estado-pago**', (r) => {
    polls += 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'en_proceso' }) });
  });

  await pagarHastaDone(page);
  await expect(page.getByText('Estamos confirmando tu plaza', { exact: false })).toBeVisible();

  // Techo del polling ~35s (RETARDOS_POLL_MS): pasado, el copy honesto de
  // «tardando» — pago recibido, confirmación por email, estudio como recurso.
  await expect(page.getByText('tardando más de lo normal', { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('escribe al estudio', { exact: false })).toBeVisible();
  expect(polls, 'sin polls el test no prueba nada').toBeGreaterThanOrEqual(2);

  // Lo que NUNCA puede pasar: anunciar la plaza sin confirmación del servidor.
  await expect(page.getByText('¡Plaza confirmada!')).not.toBeVisible();
  await expect(page.getByText('Tu plaza está confirmada', { exact: false })).not.toBeVisible();
  await expect(page.getByText('Añadir a tu calendario')).not.toBeVisible();
});

test('lista de espera: el aforo voló entre pago y reserva → se dice claro', async ({ page }) => {
  let polls = 0;
  await page.route('**/api/public/estado-pago**', (r) => {
    polls += 1;
    const body = polls === 1
      ? { estado: 'en_proceso' }
      : { estado: 'lista_espera', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await pagarHastaDone(page);

  await expect(page.getByText('¡En lista de espera!')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('la clase se ha llenado justo antes de confirmar tu plaza', { exact: false })).toBeVisible();
  await expect(page.getByText('tu bono queda en tu cuenta', { exact: false })).toBeVisible();
  expect(polls, 'sin polls el test no prueba nada').toBeGreaterThanOrEqual(2);
  // Ni confirmación ni calendario: no hay plaza que guardar.
  await expect(page.getByText('¡Plaza confirmada!')).not.toBeVisible();
  await expect(page.getByText('Añadir a tu calendario')).not.toBeVisible();
});

// ─────────────────────────────────────────────────────────────────────────────
// ⚠️ Regresión de un cuelgue REAL de producción (2026-08-20, primer pago con
// Apple Pay): `confirmPayment` puede RECHAZAR la promesa en vez de devolver
// `{ error }`. `pagar()` no tenía `try/catch`, así que la excepción se llevaba
// por delante el `setEnviando(false)` y el botón se quedaba en «Procesando el
// pago…» para siempre: sin éxito, sin error y sin forma de salir.
//
// El caso 'pending' es todavía peor y también ocurrió: una promesa que no
// resuelve NUNCA. Contra eso el `try` no basta y hace falta un tope de tiempo.
// ─────────────────────────────────────────────────────────────────────────────

for (const modo of ['throw', 'reject'] as const) {
  test(`⚠️ si Stripe.js lanza (${modo}), el botón NO se queda en «Procesando el pago…»`, async ({ page }) => {
    await pulsarPagar(page, modo);

    // El botón vuelve a estar disponible y se explica qué ha pasado.
    await expect(page.getByText('Procesando el pago…')).toHaveCount(0, { timeout: 20_000 });
    // `.first()`: el aviso tiene titular y cuerpo, y los dos empiezan igual.
    await expect(page.getByText('No hemos podido procesar el pago', { exact: false }).first()).toBeVisible();
    // Y se puede reintentar: el botón de pagar sigue vivo, no deshabilitado.
    // Nombre EXACTO, no /Pagar/: desde que existe el fallback de Bizum
    // ("Pagar con Bizum", mismo paso de pago) el regex resuelve a dos
    // botones y Playwright lo rechaza en modo estricto.
    await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeEnabled();
  });
}

test('⚠️ si la promesa no resuelve NUNCA, el tope de tiempo devuelve el control', async ({ page }) => {
  await pulsarPagar(page, 'pending');

  // Mientras corre el reloj, el botón está en su estado de proceso: eso es
  // correcto. Lo que no puede es quedarse ahí para siempre.
  await expect(page.getByText('Procesando el pago…')).toBeVisible();

  // `page.clock` está instalado, así que el tope de 90 s se puede adelantar sin
  // esperar de verdad.
  await page.clock.fastForward('01:40');

  await expect(page.getByText('Procesando el pago…')).toHaveCount(0, { timeout: 20_000 });
  // Y el mensaje NO promete que no se haya cobrado: aquí no se sabe.
  await expect(page.getByText('Comprueba tu banco', { exact: false })).toBeVisible();
});

// ─────────────────────────────────────────────────────────────────────────────
// La letra del iframe de pago. Stripe no ve las fuentes de la página: hay que
// darle sus caras, y era Google (Instrument Sans por defecto, o la del
// widget): la IP de quien paga, a un tercero. Ahora son los woff2 de Tentare.
// Se mira lo que recibe `elements()` en el stub: es todo lo que el iframe
// llegaría a ver.
// ─────────────────────────────────────────────────────────────────────────────

type OpcionesElements = { fonts?: { family?: string; src?: string; cssSrc?: string }[]; appearance?: { variables?: { fontFamily?: string } } };
const opcionesElements = (page: Page) =>
  page.evaluate(() => (window as unknown as { __TENTARE_STRIPE_ELEMENTS?: OpcionesElements[] }).__TENTARE_STRIPE_ELEMENTS ?? []);

for (const [caso, query] of [
  ['sin letra elegida, la de la página', ''],
  ['incrustada con `?fuente=Poppins`, la del widget', '&embed=1&fuente=Poppins'],
] as const) {
  test(`⚠️ el pago no le pide la letra a Google (${caso}): sale de Tentare`, async ({ page }) => {
    const google = await contarGoogleFonts(page);
    await pulsarPagar(page, 'pending', query);
    const opciones = await opcionesElements(page);
    // El control: Elements se creó de verdad (en desarrollo, StrictMode lo
    // crea dos veces; las dos con lo mismo).
    expect(opciones.length).toBeGreaterThan(0);
    // La letra que pinta la página alrededor del pago: la primera familia de
    // `--font-ui` donde se monta, con el nombre que le da `next/font/local`
    // («Plus_Jakarta_Sans»). Sin letra elegida es la de la pareja de la app;
    // antes el pago no la reconocía y pedía Instrument Sans a Google.
    // (El botón de pagar ya dice «Procesando…»: se mira la cabecera del pago.)
    const enLaPagina = await page.getByText('Confirmar reserva', { exact: true }).first().evaluate(el =>
      getComputedStyle(el).getPropertyValue('--font-ui').split(',')[0].trim().replace(/^["']|["']$/g, ''));
    const familia = `Tentare ${enLaPagina.replace(/_/g, ' ')}`;
    if (query.includes('Poppins')) expect(familia).toBe('Tentare Poppins');
    const tentare = `url(${new URL(page.url()).origin}/widget-fuentes/v1/`;
    for (const o of opciones) {
      // `fonts` solo cuenta al crear Elements: tiene que nacer ya con sus caras,
      // todas de esa familia y todas de Tentare.
      expect(o.fonts?.length).toBeGreaterThan(0);
      for (const cara of o.fonts ?? []) {
        expect(cara.family).toBe(familia);
        expect(cara.src?.startsWith(tentare), cara.src).toBe(true);
      }
      expect(o.appearance?.variables?.fontFamily).toBe(`'${familia}', system-ui, sans-serif`);
    }
    expect(google).toEqual([]);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// «Ya tenía plaza» (5-oct-2026): la socia que paga una clase en la que YA tenía
// reserva veía «Sin plaza — el estudio te contactará». El servidor ahora dice qué
// pasó con SU pago (`ya_tenia_plaza`) y qué tiene (`previa`), y la pantalla lo dice.
// ─────────────────────────────────────────────────────────────────────────────

test('ya tenía plaza CONFIRMADA: se le dice que la tiene y que el pago queda a su favor, nunca «sin plaza»', async ({ page }) => {
  let polls = 0;
  await page.route('**/api/public/estado-pago**', (r) => {
    polls += 1;
    const body = polls === 1
      ? { estado: 'en_proceso' }
      : { estado: 'ya_tenia_plaza', previa: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await pagarHastaDone(page);

  await expect(page.getByText('Ya tenías plaza en esta clase', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('queda a tu favor', { exact: false })).toBeVisible();
  await expect(page.getByText('Confirmada (ya la tenías)')).toBeVisible();
  expect(polls, 'sin polls el test no prueba nada').toBeGreaterThanOrEqual(2);
  // Lo que NO puede decirle a quien sí tiene plaza.
  await expect(page.getByText('Sin plaza', { exact: false })).toHaveCount(0);
  await expect(page.getByText('no hemos podido asignarte la plaza', { exact: false })).toHaveCount(0);
  // Tiene una clase a la que ir: el calendario sí.
  await expect(page.getByText('Añadir a tu calendario')).toBeVisible();
});

test('ya estaba en la LISTA DE ESPERA: se le dice eso, sin calendario y sin «la clase se ha llenado»', async ({ page }) => {
  let polls = 0;
  await page.route('**/api/public/estado-pago**', (r) => {
    polls += 1;
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ estado: 'ya_tenia_plaza', previa: 'lista_espera', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } }),
    });
  });

  await pagarHastaDone(page);

  await expect(page.getByText('Ya estabas en la lista de espera', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('este pago no te da plaza', { exact: false })).toBeVisible();
  expect(polls, 'sin polls el test no prueba nada').toBeGreaterThanOrEqual(1);
  await expect(page.getByText('la clase se ha llenado justo antes', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Añadir a tu calendario')).not.toBeVisible();
});

// I-037: dos pestañas en el paso de pago del mismo cobro. La segunda confirma cuando la primera ya pagó.
test('dos pestañas: la que paga tarde no ve un error y queda como pagada', async ({ context }) => {
  const [una, otra] = [await context.newPage(), await context.newPage()];
  for (const p of [una, otra]) {
    await p.route('**/api/public/estado-pago**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } }) }));
  }
  await otra.addInitScript(() => { (window as unknown as Record<string, string>).__TENTARE_PI_ESTADO = 'succeeded'; });
  const botonUna = await pulsarPagar(una, 'succeeded', '', true);
  const botonOtra = await pulsarPagar(otra, 'ya-confirmado', '', true);
  await botonUna.click();
  await expect(una.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  await botonOtra.click();
  await expect(otra.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  await expect(otra.getByText('error de procesamiento')).toHaveCount(0);
  expect(await otra.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_LLAMADAS?: number }).__TENTARE_CONFIRM_LLAMADAS), 'la segunda tiene que haber intentado confirmar').toBe(1);
});

// ── Reintentar un pago rechazado: la clase pudo llenarse mientras tanto ──
const llamadasAStripe = (page: Page) => page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_LLAMADAS?: number }).__TENTARE_CONFIRM_LLAMADAS ?? 0);
const elBancoDira = (page: Page, modo: string) => page.evaluate((m) => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = m; }, modo);

/** Primer intento rechazado por el banco. `segunda`: lo que contesta el servidor cuando se vuelve a pulsar. */
async function rechazadaYReintenta(page: Page, segunda: { status?: number; body?: unknown; abortar?: boolean }) {
  const botonPagar = await pulsarPagar(page, 'succeeded', '', true);
  await elBancoDira(page, 'card_error');
  await botonPagar.click();
  await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
  expect(await llamadasAStripe(page)).toBe(1);
  const pedidos: Record<string, unknown>[] = [];
  await page.route('**/api/public/checkout-embebido', (r) => {
    pedidos.push(r.request().postDataJSON() as Record<string, unknown>);
    return segunda.abortar ? r.abort() : r.fulfill({ status: segunda.status ?? 200, contentType: 'application/json', body: JSON.stringify(segunda.body) });
  });
  // Con la otra tarjeta el banco diría que sí: lo único que lo para es lo que conteste el servidor.
  await elBancoDira(page, 'succeeded');
  await botonPagar.click();
  await expect.poll(() => pedidos.length, { timeout: 15_000 }).toBe(1);
  return pedidos;
}

test('⚠️ rechazada, la clase se llena y vuelve a pagar: se le dice y no se le cobra', async ({ page }) => {
  const pedidos = await rechazadaYReintenta(page, { status: 409, body: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.' } });
  await expect(page.getByText('Esta clase se acaba de llenar. No te hemos cobrado nada.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/prueba con otra/i), 'no es cosa de su tarjeta').toHaveCount(0);
  expect(await llamadasAStripe(page)).toBe(1);
  // Pregunta por lo MISMO: la misma clase, con su cobro anterior y el correo con el que se creó.
  expect(pedidos[0]).toMatchObject({ studioId: STUDIO_ID, pagoAnterior: CLIENT_SECRET, socioEmail: 'marta.ruiz@example.com', aceptaCondiciones: true });
  expect(pedidos[0].sesionId).toBeTruthy();
});

test('⚠️ rechazada y sin red al volver a pagar: sin saber si hay sitio no se cobra', async ({ page }) => {
  await rechazadaYReintenta(page, { abortar: true });
  await expect(page.getByText(/No hemos podido comprobar si la clase sigue libre/)).toBeVisible({ timeout: 15_000 });
  expect(await llamadasAStripe(page)).toBe(1);
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeEnabled();
});

for (const [caso, segunda] of [
  ['el servidor devuelve el mismo cobro', { body: { clientSecret: CLIENT_SECRET } }],
  ['quedó a medias en su banco y la clase tiene sitio', { status: 409, body: { codigo: 'pago-a-medias', error: 'Tu banco está esperando.' } }],
] as const) {
  test(`rechazada y vuelve a pagar (${caso}): se cobra una vez`, async ({ page }) => {
    await page.route('**/api/public/estado-pago**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'en_proceso' }) }));
    await rechazadaYReintenta(page, segunda);
    await expect(page.getByText('Tus clases y tus bonos están en tu portal', { exact: false })).toBeVisible({ timeout: 20_000 });
    expect(await llamadasAStripe(page)).toBe(2);
  });
}

test('⚠️ rechazada y el servidor da OTRO cobro: no se paga a ciegas; se enseña su total y vuelve a poner la tarjeta', async ({ page }) => {
  await rechazadaYReintenta(page, { body: { clientSecret: 'pi_3OtroCobro000001_secret_y', total: 20 } });
  await expect(page.getByText(/Revisa el total y vuelve a poner la tarjeta/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Pagar 20 € y reservar' })).toBeEnabled({ timeout: 20_000 });
  expect(await llamadasAStripe(page), 'el nuevo no se ha confirmado solo').toBe(1);
});

// ── Se pierde la respuesta del primer intento: pudo cobrarse. Antes de nada se mira cómo quedó. ──
const quedo = (page: Page, estado: string) => page.evaluate((e) => { (window as unknown as { __TENTARE_PI_ESTADO: string }).__TENTARE_PI_ESTADO = e; }, estado);

/** El primer intento no contesta nunca (tope de 90 s) y el servidor, si se le preguntara, diría que ya tiene la clase. */
async function sinRespuesta(page: Page) {
  const botonPagar = await pulsarPagar(page, 'pending');
  await expect(page.getByText('Procesando el pago…')).toBeVisible();
  await page.clock.fastForward('01:40');
  await expect(page.getByText('Comprueba tu banco', { exact: false })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/No se ha realizado ningún cargo/), 'no se sabe').toHaveCount(0);
  const c = { pedidos: 0 };
  await page.route('**/api/public/checkout-embebido', (r) => {
    c.pedidos += 1;
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ codigo: 'necesita-entrar', error: 'Ya tienes cuenta en este estudio. Entra para seguir. No te hemos cobrado nada.' }) });
  });
  return { botonPagar, c };
}

test('⚠️ se cobró y se perdió la respuesta: al volver a pulsar queda pagada, nunca «no te hemos cobrado»', async ({ page }) => {
  await page.route('**/api/public/estado-pago**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } }) }));
  const { botonPagar, c } = await sinRespuesta(page);
  await quedo(page, 'succeeded');
  await botonPagar.click();
  await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/No te hemos cobrado nada/)).toHaveCount(0);
  expect(await llamadasAStripe(page), 'no se cobra otra vez').toBe(1);
  expect(c.pedidos).toBe(0);
});

test('⚠️ se perdió la respuesta y Stripe tampoco dice cómo quedó: ni se cobra ni se promete que no se ha cobrado', async ({ page }) => {
  const { botonPagar, c } = await sinRespuesta(page);
  await page.evaluate(() => { (window as unknown as { __TENTARE_PI_TARDA: number }).__TENTARE_PI_TARDA = 3_600_000; });
  await botonPagar.click();
  await expect(page.getByText('Procesando el pago…')).toBeVisible();
  await page.clock.fastForward('00:15');
  await expect(page.getByText(/No hemos podido comprobar si el pago se ha hecho/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/ningún cargo|No te hemos cobrado/)).toHaveCount(0);
  expect(await llamadasAStripe(page)).toBe(1);
  expect(c.pedidos).toBe(0);
});

test('⚠️ Stripe.js lanza un error pero el cobro se hizo: queda pagada', async ({ page }) => {
  await page.route('**/api/public/estado-pago**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } }) }));
  const botonPagar = await pulsarPagar(page, 'reject', '', true);
  await quedo(page, 'succeeded');
  await botonPagar.click();
  await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/ningún cargo/)).toHaveCount(0);
  expect(await llamadasAStripe(page)).toBe(1);
});

test('⚠️ el servidor dice que ESTE cobro ya está en marcha: a esperar la plaza, sin pagar otra vez', async ({ page }) => {
  await page.route('**/api/public/estado-pago**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'en_proceso' }) }));
  await rechazadaYReintenta(page, { status: 409, body: { codigo: 'pago-en-curso', pi: 'pi_3QeXaMPLe000000000000', error: 'Ya tienes un pago de esta clase en marcha. No vuelvas a pagar.' } });
  await expect(page.getByText('Tus clases y tus bonos están en tu portal', { exact: false })).toBeVisible({ timeout: 20_000 });
  expect(await llamadasAStripe(page)).toBe(1);
});

test('⚠️ el servidor no contesta al volver a pagar: la pantalla no se queda en «Procesando el pago…»', async ({ page }) => {
  const botonPagar = await pulsarPagar(page, 'succeeded', '', true);
  await elBancoDira(page, 'card_error');
  await botonPagar.click();
  await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
  let pedidos = 0;
  await page.route('**/api/public/checkout-embebido', () => { pedidos += 1; });
  await botonPagar.click();
  await expect.poll(() => pedidos, { timeout: 15_000 }).toBe(1);
  await page.clock.fastForward('01:40');
  await expect(page.getByText(/No hemos podido comprobar si la clase sigue libre/)).toBeVisible({ timeout: 20_000 });
  await expect(botonPagar).toBeEnabled();
  expect(await llamadasAStripe(page)).toBe(1);
});

for (const sitioPerdido of [true, false]) {
  test(`plaza confirmada, ${sitioPerdido ? 'pero el sitio que eligió lo cogieron mientras pagaba: se le dice' : 'con su sitio: no se dice nada de él'}`, async ({ page }) => {
    await page.route('**/api/public/estado-pago**', (r) => r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' }, ...(sitioPerdido ? { sitioPerdido: true } : {}) }),
    }));
    await pagarHastaDone(page);
    await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/el sitio que elegiste lo cogieron antes/)).toHaveCount(sitioPerdido ? 1 : 0);
  });
}

// ── Con un intento sin resolver, vuelve a «Tus datos» (o cierra) y continúa: es SU cobro, y el servidor lo mira antes de nada ──
const PI = 'pi_3QeXaMPLe000000000000';
const CONFIRMADA = { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T10:00:00' } };
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Contesta a cada petición de cobro como el servidor: a quien demuestra tener ese cobro en pantalla, lo que ha pasado con él. */
async function conElCobroDeAntes(page: Page, ruta: string, suCobro: { status: number; body: unknown }, sinDemostrarlo: { status: number; body: unknown }) {
  const pedidos: Record<string, unknown>[] = [];
  await page.route(ruta, (r) => {
    const b = r.request().postDataJSON() as Record<string, unknown>;
    pedidos.push(b);
    const c = b.pagoAnterior === CLIENT_SECRET ? suCobro : sinDemostrarlo;
    return r.fulfill(json(c.status, c.body));
  });
  return pedidos;
}
/** Lo que contestaría sin saber que ese cobro es suyo: la clase la ha llenado su propia reserva. */
const LLENA = { status: 409, body: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.' } };
const PAGADO = { status: 409, body: { codigo: 'pago-en-curso', pi: PI, error: 'Ya has pagado esta clase (o se está pagando). Estamos confirmando tu plaza: no vuelvas a pagar.' } };

async function rellenarYContinuar(page: Page) {
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();
}

for (const [caso, volver] of [
  ['vuelve a «Tus datos»', async (page: Page) => { await page.getByRole('button', { name: 'Editar mis datos' }).click(); }],
  ['cierra y vuelve a elegir la clase', async (page: Page) => {
    await page.getByRole('button', { name: 'Editar mis datos' }).click();
    await page.getByRole('button', { name: 'Volver a la clase' }).click();
    await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  }],
] as const) {
  test(`⚠️ se cobró y se perdió la respuesta, ${caso} y continúa: queda pagada, nunca «no te hemos cobrado»`, async ({ page }) => {
    await page.route('**/api/public/estado-pago**', (r) => r.fulfill(json(200, CONFIRMADA)));
    await sinRespuesta(page);
    const pedidos = await conElCobroDeAntes(page, '**/api/public/checkout-embebido', PAGADO, LLENA);
    await volver(page);
    await rellenarYContinuar(page);
    await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/no te hemos cobrado/i)).toHaveCount(0);
    expect(await llamadasAStripe(page), 'no se cobra otra vez').toBe(1);
    expect(pedidos).toHaveLength(1);
  });
}

test('⚠️ no se sabe cómo quedó el pago anterior: al continuar no se abre otro ni se promete que no se ha cobrado', async ({ page }) => {
  await sinRespuesta(page);
  const error = 'No hemos podido comprobar cómo ha quedado el pago que ya habías empezado, así que no hemos abierto otro. Mira tu banco y vuelve a intentarlo en un momento.';
  await conElCobroDeAntes(page, '**/api/public/checkout-embebido', { status: 503, body: { codigo: 'error', error } }, LLENA);
  await page.getByRole('button', { name: 'Editar mis datos' }).click();
  await rellenarYContinuar(page);
  await expect(page.getByText(error)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/no te hemos cobrado/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pagar / })).toHaveCount(0);
  expect(await llamadasAStripe(page)).toBe(1);
});

test('⚠️ el pago hecho era con otro correo: se le dice, y al volver a elegir la clase paga la de la otra persona', async ({ page }) => {
  await sinRespuesta(page);
  const error = 'El pago que empezaste en esta pantalla, con otro correo, ya se ha hecho o se está haciendo.';
  const pedidos = await conElCobroDeAntes(page, '**/api/public/checkout-embebido',
    { status: 409, body: { codigo: 'pagado-con-otro-correo', error } }, { status: 200, body: { clientSecret: 'pi_3DeLaAmiga0001_secret_y', total: 18 } });
  await page.getByRole('button', { name: 'Editar mis datos' }).click();
  await page.getByPlaceholder('Email').fill('amiga@example.com');
  // Mientras siga en esta pantalla, insistir tampoco abre otro cobro.
  for (const n of [1, 2]) {
    await rellenarYContinuar(page);
    await expect.poll(() => pedidos.length).toBe(n);
    await expect(page.getByText(error)).toBeVisible({ timeout: 15_000 });
  }
  await page.getByRole('button', { name: 'Volver a la clase' }).click();
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await rellenarYContinuar(page);
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeEnabled({ timeout: 20_000 });
  expect(pedidos.map((p) => p.pagoAnterior ?? null)).toEqual([CLIENT_SECRET, CLIENT_SECRET, null]);
});

test('⚠️ dejó a medias la verificación de su banco y vuelve atrás: al continuar dice que lo deja y paga con otro cobro, sin esperar', async ({ page }) => {
  const botonPagar = await pulsarPagar(page, 'succeeded', '', true);
  await elBancoDira(page, 'card_error');
  await botonPagar.click();
  await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
  const pedidos: Record<string, unknown>[] = [];
  await page.route('**/api/public/checkout-embebido', (r) => {
    const b = r.request().postDataJSON() as Record<string, unknown>;
    pedidos.push(b);
    return r.fulfill(b.abandonaPagoAnterior === true
      ? json(200, { clientSecret: 'pi_3OtroCobro000001_secret_y', total: 18 })
      : json(409, { codigo: 'pago-a-medias', error: 'Tienes un pago de esta clase a medias (la verificación de tu banco).' }));
  });
  // Reintentar sin salir sigue siendo el MISMO cobro: ahí no lo deja.
  await botonPagar.click();
  await expect.poll(() => pedidos.length, { timeout: 15_000 }).toBe(1);
  await expect.poll(() => llamadasAStripe(page)).toBe(2);
  expect(pedidos[0]).toMatchObject({ pagoAnterior: CLIENT_SECRET });
  expect(pedidos[0]).not.toHaveProperty('abandonaPagoAnterior');
  await page.getByRole('button', { name: 'Editar mis datos' }).click();
  await rellenarYContinuar(page);
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeEnabled({ timeout: 20_000 });
  expect(pedidos).toHaveLength(2);
  expect(pedidos[1]).toMatchObject({ pagoAnterior: CLIENT_SECRET, abandonaPagoAnterior: true });
  await expect(page.getByText(/a medias/)).toHaveCount(0);
});

test('⚠️ se cobró con tarjeta, se perdió la respuesta y prueba con Bizum: no se abre otro cobro, queda pagada', async ({ page }) => {
  await page.route('**/api/public/estado-pago**', (r) => r.fulfill(json(200, CONFIRMADA)));
  await sinRespuesta(page);
  const pedidos = await conElCobroDeAntes(page, '**/api/stripe/checkout', PAGADO, { status: 200, body: { url: '/segundo-cobro' } });
  await page.getByRole('button', { name: /Bizum/ }).click();
  await expect(page.getByText('¡Plaza confirmada!')).toBeVisible({ timeout: 30_000 });
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ pagoAnterior: CLIENT_SECRET, abandonaPagoAnterior: true });
  expect(page.url()).not.toContain('segundo-cobro');
});

test('⚠️ salió a pagar con Bizum, volvió sin terminar y paga con tarjeta: dice qué página dejó abierta, y solo la de esa clase', async ({ page }) => {
  await pulsarPagar(page, 'succeeded', '', true);
  // Stripe la devuelve a /reservar: la página se ha recargado entera, y lo que tenía en memoria ya no está.
  await page.route('**/api/stripe/checkout', (r) => r.fulfill(json(200, { url: `/reservar/${SLUG}?tab=clases&vuelta=1`, paginaDeStripe: 'cs_test_e2eBizum' })));
  await page.getByRole('button', { name: /Bizum/ }).click();
  await page.waitForURL(/vuelta=1/);
  const pedidos: Record<string, unknown>[] = [];
  await page.route('**/api/public/checkout-embebido', (r) => {
    pedidos.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(json(200, { clientSecret: 'pi_3OtroCobro000001_secret_y', total: 18 }));
  });
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click({ timeout: 30_000 });
  await rellenarYContinuar(page);
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeEnabled({ timeout: 20_000 });
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ paginaDeStripeAnterior: 'cs_test_e2eBizum' });
});
