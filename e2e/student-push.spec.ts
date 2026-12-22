import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, sembrarSociaCompleta } from './socia-completa';

// Avisos push en ESTE dispositivo (Preferencias).
//
// Lo que rompe a una alumna: un interruptor que dice «activado» sin que el
// servidor tenga la suscripción, o una tarjeta que no aparece porque el
// navegador está en un estado que la pantalla no contempla (iPhone sin
// instalar, permiso bloqueado).
//
// El Chromium de Playwright no tiene servicio de push real, y `public/sw.js`
// tiene handler `fetch` + `clients.claim()`: si se registrara de verdad, las
// peticiones dejarían de pasar por `page.route`. Por eso PushManager, el
// registro del SW y el permiso se fingen en la FRONTERA del navegador y se
// comprueba todo lo que hay de nuestro lado: estado pintado, qué se manda al
// servidor y cómo reacciona la pantalla a la respuesta.

const base = `/portal/${SLUG}`;
const PREFS = `${base}/perfil/preferencias`;

type Permiso = 'default' | 'denied' | 'granted';

/** Finge el navegador: permiso, si concede al pedirlo, y si ya hay suscripción. */
async function fingirNavegador(page: Page, permiso: Permiso, opts: { concede?: boolean; suscrita?: boolean } = {}) {
  await page.addInitScript(({ permiso, concede, suscrita }) => {
    type Sub = { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> };
    let sub: Sub | null = null;
    const fake = (nombre: string): Sub => {
      const s: Sub = {
        endpoint: `https://push.e2e.test/${nombre}`,
        toJSON: () => ({ endpoint: s.endpoint, keys: { p256dh: 'p256dh-e2e', auth: 'auth-e2e' } }),
        unsubscribe: async () => { sub = null; return true; },
      };
      return s;
    };
    if (suscrita) sub = fake('inicial');
    const reg = {
      active: {},
      scope: `${location.origin}/portal/tentare/`,
      pushManager: {
        getSubscription: async () => sub,
        subscribe: async () => { sub = fake('nueva'); return sub; },
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) },
    });
    const w = window as unknown as Record<string, unknown>;
    if (!('PushManager' in window)) w.PushManager = function PushManager() { /* finge */ };
    const N = {
      permission: permiso as string,
      requestPermission: async () => { N.permission = concede ? 'granted' : 'denied'; return N.permission; },
    };
    Object.defineProperty(window, 'Notification', { configurable: true, value: N });
  }, { permiso, concede: opts.concede ?? true, suscrita: opts.suscrita ?? false });
}

interface Peticion { method: string; auth: string | undefined; body: Record<string, unknown> }

/** Mocks de lectura de la pantalla + captura de lo que va a /subscribe. */
async function montarPreferencias(page: Page, respuestaSubscribe = 200) {
  await sembrarSociaCompleta(page);
  const peticiones: Peticion[] = [];
  const consultas: string[] = [];
  const registrada = { valor: true };
  await page.route((u) => u.pathname === '/api/notifications', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) }));
  await page.route('**/api/notifications/preferences', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.request().method() === 'GET' ? { prefs: {} } : { ok: true }) }));
  // Por pathname: el glob `**/subscribe` no casa con `?endpoint=…` (el GET).
  await page.route((u) => u.pathname === '/api/notifications/subscribe', (r) => {
    const req = r.request();
    // El GET es la pregunta «¿sigue registrado este dispositivo?» (la pantalla no
    // dice «activados» sin comprobarlo): no es una escritura y no se cuenta con
    // ellas. El servidor real contesta que sí lo tiene.
    if (req.method() === 'GET') {
      consultas.push(new URL(req.url()).searchParams.get('endpoint') ?? '');
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ registrada: registrada.valor }) });
    }
    peticiones.push({ method: req.method(), auth: req.headers()['authorization'], body: req.postDataJSON() as Record<string, unknown> });
    return r.fulfill({ status: respuestaSubscribe, contentType: 'application/json', body: JSON.stringify(respuestaSubscribe === 200 ? { ok: true } : { error: 'boom' }) });
  });
  return Object.assign(peticiones, { consultas, registrada });
}

const tarjeta = (page: Page) => page.getByTestId('push-dispositivo');
const interruptor = (page: Page) => tarjeta(page).getByRole('switch');

test.describe('Student PWA · avisos push en este dispositivo', () => {
  test('sin decidir → ofrece activar; al activar manda la suscripción al servidor y pinta activado', async ({ page }) => {
    await fingirNavegador(page, 'default');
    const peticiones = await montarPreferencias(page);
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'default', { timeout: 30_000 });
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
    await interruptor(page).click();

    await expect.poll(() => peticiones.length).toBe(1);
    const [p] = peticiones;
    expect(p.method).toBe('POST');
    // El endpoint valida el JWT: sin cabecera todo dispositivo se registraría anónimo → 401.
    expect(p.auth).toMatch(/^Bearer /);
    // Y el estudio no lo decide el cliente a la ligera: es el de la sesión.
    expect(p.body.studioId).toBe(STUDIO_ID);
    const sub = p.body.subscription as { endpoint: string; keys: { p256dh: string; auth: string } };
    expect(sub.endpoint).toBe('https://push.e2e.test/nueva');
    expect(sub.keys.p256dh).toBeTruthy();
    expect(sub.keys.auth).toBeTruthy();

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-on');
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  });

  test('si el servidor NO guarda la suscripción, la pantalla no dice «activado»', async ({ page }) => {
    // Es la mentira que no queremos: el navegador suscrito, la tabla vacía, y
    // la alumna convencida de que le van a avisar.
    await fingirNavegador(page, 'default');
    await montarPreferencias(page, 500);
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'default', { timeout: 30_000 });
    await interruptor(page).click();

    await expect(page.getByText(/no hemos podido activar los avisos/i)).toBeVisible();
    // Permiso concedido pero sin suscripción: se deshizo la del navegador.
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-off');
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('ya suscrita → desactivar borra en el servidor POR ENDPOINT y apaga', async ({ page }) => {
    await fingirNavegador(page, 'granted', { suscrita: true });
    const peticiones = await montarPreferencias(page);
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-on', { timeout: 30_000 });
    await interruptor(page).click();

    // Contra el build, al abrir la app ya se ha renovado esta suscripción (un
    // POST): lo que se comprueba aquí es el borrado, no la primera petición.
    const borrados = () => peticiones.filter((p) => p.method === 'DELETE');
    await expect.poll(() => borrados().length).toBe(1);
    expect(borrados()[0].body.endpoint).toBe('https://push.e2e.test/inicial');
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-off');
  });

  test('el navegador está suscrito pero el servidor NO lo tiene: se repara solo y dice «activado»', async ({ page }) => {
    // El estado que antes se pintaba como activado sin serlo: permiso concedido,
    // PushSubscription viva, fila borrada en el servidor.
    await fingirNavegador(page, 'granted', { suscrita: true });
    const peticiones = await montarPreferencias(page);
    peticiones.registrada.valor = false;
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-on', { timeout: 30_000 });
    expect(peticiones.consultas.length).toBeGreaterThan(0);
    const posts = peticiones.filter((p) => p.method === 'POST');
    expect(posts.length).toBeGreaterThan(0); // contador: no es verdad «por no haber intentado nada»
    expect((posts[0].body.subscription as { endpoint: string }).endpoint).toBe('https://push.e2e.test/inicial');
  });

  test('el navegador está suscrito, el servidor NO lo tiene y no se puede reparar: NO dice «activado»', async ({ page }) => {
    await fingirNavegador(page, 'granted', { suscrita: true });
    const peticiones = await montarPreferencias(page, 500);
    peticiones.registrada.valor = false;
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'granted-off', { timeout: 30_000 });
    expect(peticiones.filter((p) => p.method === 'POST').length).toBeGreaterThan(0);
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('permiso rechazado al pedirlo → sigue apagado y no se manda nada', async ({ page }) => {
    await fingirNavegador(page, 'default', { concede: false });
    const peticiones = await montarPreferencias(page);
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'default', { timeout: 30_000 });
    await interruptor(page).click();

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'denied');
    await expect(interruptor(page)).toHaveCount(0);
    expect(peticiones).toHaveLength(0);
  });

  test('permiso bloqueado → sin interruptor, y dice dónde arreglarlo', async ({ page }) => {
    await fingirNavegador(page, 'denied');
    await montarPreferencias(page);
    await page.goto(PREFS);

    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'denied', { timeout: 30_000 });
    await expect(interruptor(page)).toHaveCount(0);
    await expect(tarjeta(page).getByText(/ajustes del navegador/i)).toBeVisible();
  });

  test.describe('el interruptor de Avisos', () => {
    const AVISOS = `${base}/notificaciones`;
    const fila = (page: Page) => page.getByTestId('avisos-interruptor');
    const apagadosAposta = (page: Page) => page.evaluate((k) => localStorage.getItem(k), `tentare:avisos-apagados:${SLUG}`);

    test('se puede apagar desde Avisos, borra en el servidor y recuerda que lo apagó ella', async ({ page }) => {
      await fingirNavegador(page, 'granted', { suscrita: true });
      const peticiones = await montarPreferencias(page);
      await page.goto(AVISOS);

      await expect(fila(page)).toHaveAttribute('data-estado', 'granted-on', { timeout: 30_000 });
      await fila(page).getByRole('switch').click();

      const borrados = () => peticiones.filter((p) => p.method === 'DELETE');
      await expect.poll(() => borrados().length).toBe(1); // contador: no es verdad «por no haber intentado nada»
      expect(borrados()[0].body.endpoint).toBe('https://push.e2e.test/inicial');
      await expect(fila(page)).toHaveAttribute('data-estado', 'granted-off');
      // Sin esto, Inicio le volvía a ofrecer «Activa los avisos» al instante.
      expect(await apagadosAposta(page)).toBe('1');
    });

    test('se puede volver a encender desde Avisos y se olvida que lo había apagado', async ({ page }) => {
      await fingirNavegador(page, 'granted');
      const peticiones = await montarPreferencias(page);
      await page.addInitScript((k) => localStorage.setItem(k, '1'), `tentare:avisos-apagados:${SLUG}`);
      await page.goto(AVISOS);

      await expect(fila(page)).toHaveAttribute('data-estado', 'granted-off', { timeout: 30_000 });
      await fila(page).getByRole('switch').click();

      await expect.poll(() => peticiones.filter((p) => p.method === 'POST').length).toBeGreaterThan(0);
      await expect(fila(page)).toHaveAttribute('data-estado', 'granted-on');
      expect(await apagadosAposta(page)).toBeNull();
    });
  });

  test.describe('iPhone en Safari, sin añadir a inicio', () => {
    test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });

    test('pide instalar la app en vez de decir que el navegador no admite avisos', async ({ page }) => {
      // Safari iOS sin PWA no expone PushManager: sin esta rama la alumna
      // leería «tu navegador no admite avisos» pudiendo arreglarlo en dos toques.
      await fingirNavegador(page, 'default');
      await montarPreferencias(page);
      await page.goto(PREFS);

      await expect(tarjeta(page)).toHaveAttribute('data-estado', 'ios-sin-instalar', { timeout: 30_000 });
      await expect(interruptor(page)).toHaveCount(0);
      await expect(tarjeta(page).getByText(/Añadir a pantalla de inicio/)).toBeVisible();
    });
  });
});

// Renovar la suscripción al abrir la app (RegistroSW → renovarSuscripcionPush).
// Un iPhone con una suscripción antigua recibía «enviado» y no mostraba nada
// (producción, 21-sep). Solo contra el build: en `next dev` no se registra el
// service worker, a propósito (cachearía el HTML de Next).
test.describe('Student PWA · renovar la suscripción al abrir', () => {
  test.skip(process.env.E2E_USA_BUILD !== '1', 'RegistroSW solo actúa en el build de producción');

  test('suscrita: al abrir manda SU suscripción al servidor, y una sola vez al día', async ({ page }) => {
    await fingirNavegador(page, 'granted', { suscrita: true });
    const peticiones = await montarPreferencias(page);
    await page.goto(PREFS);

    await expect.poll(() => peticiones.length, { timeout: 30_000 }).toBe(1);
    expect(peticiones[0].method).toBe('POST');
    expect(peticiones[0].auth).toMatch(/^Bearer /);
    expect(peticiones[0].body.studioId).toBe(STUDIO_ID);
    expect((peticiones[0].body.subscription as { endpoint: string }).endpoint).toBe('https://push.e2e.test/inicial');

    // Otra vez el mismo día: no se repite.
    await page.reload();
    await expect(page.locator('body')).toBeVisible();
    await page.waitForTimeout(2_000);
    expect(peticiones).toHaveLength(1);
  });

  test('con permiso pero sin suscripción (apagó los avisos) no la vuelve a suscribir', async ({ page }) => {
    await fingirNavegador(page, 'granted', { suscrita: false });
    const peticiones = await montarPreferencias(page);
    await page.goto(PREFS);

    await expect(page.locator('body')).toBeVisible();
    await page.waitForTimeout(3_000);
    expect(peticiones).toHaveLength(0);
  });
});

for (const falla of [false, true]) {
  test(`recuperar la bandeja es una elección explícita y conserva el push (${falla ? 'fallo' : 'guardado'})`, async ({ page }) => {
    await fingirNavegador(page, 'granted', { suscrita: true });
    await montarPreferencias(page);
    const cambios: Record<string, unknown>[] = [];
    await page.route('**/api/notifications/preferences', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { prefs: { reservas: { inapp: false, push: false } } } });
      cambios.push(r.request().postDataJSON());
      return r.fulfill({ status: falla ? 500 : 200, json: falla ? { error: 'Error' } : { ok: true } });
    });
    await page.goto(PREFS);
    await page.getByText('Avisos dentro de la app', { exact: true }).click();
    const control = page.getByRole('switch', { name: 'Reservas y listas de espera', exact: true });
    await expect(control).toHaveAttribute('aria-checked', 'false');
    expect(cambios).toHaveLength(0);
    await control.click();
    await expect.poll(() => cambios.length).toBe(1);
    expect(cambios[0]).toEqual({ studioId: STUDIO_ID, category: 'reservas', inapp: true });
    await expect(control).toHaveAttribute('aria-checked', falla ? 'false' : 'true');
    if (falla) await expect(page.getByText('No hemos podido guardar ese cambio.')).toBeVisible();
  });
}
