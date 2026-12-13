import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, sembrarSociaCompleta } from './socia-completa';

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
const base = `/portal/${SLUG}`;
async function montarPreferencias(page: Page) {
  await sembrarSociaCompleta(page);
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill({ json: { items: [] } }));
  await page.route('**/api/notifications/preferences', (r) => r.fulfill({ json: { prefs: {} } }));
}

// El plugin de Capacitor real, con la frontera de iOS simulada. La prueba
// verifica que el toque llegue a requestPermissions ANTES de registrar en APNs.
async function fingirIOSNativo(page: Page, opts: { permiso?: 'prompt' | 'granted'; falla?: boolean; endpoint?: boolean } = {}) {
  await page.addInitScript(({ inicial, falla, endpoint }) => {
    let permiso = inicial;
    let peticiones = 0;
    const escuchas: { evento: string; cb: (v: unknown) => void }[] = [];
    const w = window as unknown as Record<string, unknown>;
    if (endpoint) localStorage.setItem('tentare:push-nativo:endpoint', `apns://app.tentare/${'a'.repeat(64)}`);
    // Capacitor core detecta iOS por el WKWebView al importar el plugin.
    w.webkit = { messageHandlers: { bridge: {} } };
    w.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'ios',
      PluginHeaders: [
        { name: 'PushNotifications', methods: ['checkPermissions', 'requestPermissions', 'register', 'removeListener'].map((name) => ({ name, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }]) },
        { name: 'App', methods: [{ name: 'getInfo', rtype: 'promise' }, { name: 'removeListener', rtype: 'promise' }, { name: 'addListener', rtype: 'callback' }] },
      ],
      nativeCallback: (_p: string, m: string, o: { eventName?: string }, cb: (d: unknown) => void) => {
        if (m === 'addListener' && o.eventName) escuchas.push({ evento: o.eventName, cb });
        return Promise.resolve(`push-${escuchas.length}`);
      },
      nativePromise: async (p: string, m: string) => {
        if (p === 'App' && m === 'getInfo') return { id: 'app.tentare', name: 'Tentare', version: '1', build: '1' };
        if (p === 'App') return {};
        if (p !== 'PushNotifications') throw new Error('plugin ajeno a la prueba');
        if (m === 'checkPermissions') return { receive: permiso };
        if (m === 'requestPermissions') { peticiones++; if (falla) throw new Error('puente no disponible'); permiso = 'granted'; return { receive: permiso }; }
        if (m === 'register') queueMicrotask(() => { for (const e of escuchas) if (e.evento === 'registration') e.cb({ value: 'a'.repeat(64) }); });
        return {};
      },
    };
    w.__peticionesPermisoIOS = () => peticiones;
  }, { inicial: opts.permiso ?? 'prompt', falla: opts.falla ?? false, endpoint: opts.endpoint ?? false });
}

for (const falla of [false, true]) {
  test(`iOS nativo pide permiso al tocar y ${falla ? 'permite reintentar un fallo del puente' : 'guarda el token APNs con sesión'}`, async ({ page }) => {
    await fingirIOSNativo(page, { falla });
    await montarPreferencias(page);
    const cuerpos: Record<string, unknown>[] = [];
    let registrada = false;
    await page.route((u) => u.pathname === '/api/notifications/subscribe', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { registrada } });
      cuerpos.push(r.request().postDataJSON());
      registrada = true;
      expect(r.request().headers().authorization).toBeTruthy();
      return r.fulfill({ json: { ok: true, endpoint: `apns://app.tentare/${'a'.repeat(64)}` } });
    });
    await page.goto(`${base}/notificaciones`);
    const tarjetaNativa = page.getByTestId('avisos-interruptor');
    await expect(tarjetaNativa).toHaveAttribute('data-estado', 'default', { timeout: 30_000 });
    expect(await page.evaluate(() => (window as unknown as { __peticionesPermisoIOS: () => number }).__peticionesPermisoIOS())).toBe(0);
    await tarjetaNativa.getByRole('switch').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __peticionesPermisoIOS: () => number }).__peticionesPermisoIOS())).toBe(1);
    if (falla) {
      await expect(tarjetaNativa.getByRole('switch')).toBeEnabled();
      await expect(tarjetaNativa).toHaveAttribute('data-estado', 'default');
      expect(cuerpos).toHaveLength(0);
    } else {
      await expect(tarjetaNativa).toHaveAttribute('data-estado', 'granted-on');
      expect(cuerpos[0]).toMatchObject({ studioId: STUDIO_ID, nativo: { plataforma: 'ios', token: 'a'.repeat(64), bundleId: 'app.tentare' } });
    }
  });
}

test('iOS no dice activado cuando el servidor falla al comprobar su registro', async ({ page }) => {
  await fingirIOSNativo(page, { permiso: 'granted', endpoint: true });
  await montarPreferencias(page);
  await page.route((u) => u.pathname === '/api/notifications/subscribe', (r) => r.fulfill({ status: 503, json: { error: 'No disponible' } }));
  await page.goto(`${base}/notificaciones`);
  await expect(page.getByTestId('avisos-interruptor')).toHaveAttribute('data-estado', 'granted-off', { timeout: 30_000 });
});

test('iPhone registrado con todos los tipos apagados explica el silencio sin encenderlos', async ({ page }) => {
  await fingirIOSNativo(page, { permiso: 'granted', endpoint: true });
  await montarPreferencias(page);
  let escrituras = 0;
  await page.route('**/api/notifications/preferences', (r) => {
    if (r.request().method() !== 'GET') escrituras++;
    return r.fulfill({ json: { prefs: Object.fromEntries(['reservas', 'clases', 'pagos', 'mensajeria', 'sistema', 'red', 'marketing'].map((c) => [c, { push: false, inapp: false, pushEventos: {} }])) } });
  });
  await page.route((u) => u.pathname === '/api/notifications/subscribe', (r) => r.fulfill({ json: { registrada: true } }));
  await page.goto(`${base}/notificaciones`);
  await expect(page.getByText('Dispositivo registrado; avisos silenciados')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Elegir qué avisos recibir' })).toHaveAttribute('href', `${base}/perfil/preferencias#avisos-movil`);
  expect(escrituras).toBe(0);
});
