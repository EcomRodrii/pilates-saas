import { test, expect, type Page, type Route } from '@playwright/test';

// Una propietaria invitada al equipo de OTRO estudio. Antes aceptaba y acababa en el suyo sin que nada lo dijera
// (o, con la verificación en dos pasos, ni siquiera se unía). Todo simulado y ficticio; la RLS de verdad la
// prueba supabase/tests/invitacion-multiestudio.test.ts.

const TOKEN = 'payload-de-prueba.firma-de-prueba';
const STORAGE_KEY = 'sb-example-auth-token';
const ESTUDIOS = [
  { id: 'studio-propio', nombre: 'Estudio Propio', slug: 'propio', ciudad: null, rol: 'PROPIETARIO' },
  { id: 'studio-invita', nombre: 'Estudio Invita', slug: 'invita', ciudad: null, rol: 'RECEPCION' },
];

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// Un token con forma de JWT: el nivel de la verificación en dos pasos se lee de él.
const parte = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const ACCESO = `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: 'auth-e2e-duena', role: 'authenticated', aal: 'aal1', exp: 4102444800 })}.${parte('firma')}`;
const UNIDA = { status: 200, body: { vinculadas: 1, estudioId: 'studio-invita' } };

type Reclamo = { status: number; body: unknown };
/** `reclamos`: lo que contesta el servidor cada vez que se intenta aceptar (la última se repite). */
async function montar(
  page: Page, reclamos: Reclamo | Reclamo[],
  opciones: { sinSesion?: boolean; yaVinculada?: boolean; dobleFactor?: boolean; estudios?: unknown } = {},
) {
  if (!opciones.sinSesion) await page.addInitScript(([key, acceso, factores]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: acceso, refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: 'auth-e2e-duena', email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', factors: factores,
        app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, ACCESO, opciones.dobleFactor ? [{ id: 'f1', factor_type: 'totp', status: 'verified' }] : []] as const);
  const elegidas: { studio_id?: string }[] = [];
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/rest/v1/rpc/mis_estudios**', route => json(route, opciones.estudios ?? ESTUDIOS));
  await page.route('**/rest/v1/sesion_activa**', route => {
    if (route.request().method() === 'POST') elegidas.push(route.request().postDataJSON());
    return json(route, []);
  });
  await page.route('**/api/public/invitacion**', route => json(route, {
    ...(opciones.yaVinculada ? { yaVinculada: true } : { yaVinculada: false, nombre: 'Marta', email: 'du•••@example.com' }),
    estudio: 'Estudio Invita', rol: 'RECEPCION', slug: 'invita',
  }));
  const cola = Array.isArray(reclamos) ? [...reclamos] : [reclamos];
  await page.route('**/api/equipo/reclamar**', route => {
    const r = cola.length > 1 ? cola.shift()! : cola[0];
    return json(route, r.body, r.status);
  });
  return elegidas;
}

for (const [nombre, tamano] of [['escritorio', { width: 1280, height: 800 }], ['móvil', { width: 390, height: 844 }]] as const) {
  test(`aceptar con la cuenta abierta deja elegir estudio y entra en el que invitó (${nombre})`, async ({ page }) => {
    await page.setViewportSize(tamano);
    const elegidas = await montar(page, UNIDA);
    await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
    await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });

    const selector = page.getByTestId('elegir-estudio');
    await expect(selector).toBeVisible({ timeout: 30_000 });
    await expect(selector.getByRole('heading')).toHaveText('Ya formas parte de Estudio Invita');
    await expect(selector.getByRole('button', { name: /Estudio Propio/ })).toBeVisible();
    expect(elegidas, 'no se cambia de estudio sin elegirlo').toHaveLength(0);

    await selector.getByRole('button', { name: /Estudio Invita/ }).click();
    await expect.poll(() => elegidas.map(e => e.studio_id)).toEqual(['studio-invita']);
  });
}

test('con otra cuenta: se dice por qué y no se une ni se cambia de estudio', async ({ page }) => {
  const motivo = 'Esta invitación es para otro correo.';
  const elegidas = await montar(page, { status: 409, body: { error: motivo } });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });
  await expect(page.getByTestId('invitacion-no-aceptada')).toContainText(motivo, { timeout: 30_000 });
  await expect(page.getByTestId('elegir-estudio')).toHaveCount(0);
  expect(elegidas).toHaveLength(0);
});

test('tras un «no» definitivo el enlace no se queda pendiente, y se puede volver al panel propio', async ({ page }) => {
  // Con la verificación en dos pasos el correo se comprueba después del código: el primer
  // intento (en /login) no lo aclara, y el enlace seguía guardado para siempre en la pestaña.
  await montar(page, { status: 409, body: { error: 'Esta invitación es para otro correo.' } });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.evaluate((token) => sessionStorage.setItem('pending_invitacion', token), TOKEN);
  await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });
  await expect(page.getByTestId('invitacion-no-aceptada')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => sessionStorage.getItem('pending_invitacion'))).toBeNull();
  await page.getByTestId('invitacion-mi-panel').click();
  await page.waitForURL(/\/dashboard/, { timeout: 60_000 });
});

test('«ahora no» lleva al panel propio sin aceptar y sin dejar el enlace pendiente', async ({ page }) => {
  await montar(page, UNIDA);
  let reclamos = 0;
  page.on('request', r => { if (r.url().includes('/api/equipo/reclamar')) reclamos += 1; });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.evaluate((token) => sessionStorage.setItem('pending_invitacion', token), TOKEN);
  await page.getByTestId('invitacion-mi-panel').click({ timeout: 30_000 });
  await page.waitForURL(/\/dashboard/, { timeout: 60_000 });
  expect(await page.evaluate(() => sessionStorage.getItem('pending_invitacion'))).toBeNull();
  expect(reclamos).toBe(0);
});

test('la invitación ya no está disponible: con la cuenta abierta se puede volver al panel propio', async ({ page }) => {
  await montar(page, UNIDA);
  await page.route('**/api/public/invitacion**', route => json(route, { error: 'Esta invitación ya no está disponible.' }, 404));
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await expect(page.getByRole('heading', { name: 'Invitación no disponible' })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('invitacion-mi-panel').click();
  await page.waitForURL(/\/dashboard/, { timeout: 60_000 });
});

test('si al entrar no se puede activar, se vuelve a la invitación en vez de seguir al estudio de siempre', async ({ page }) => {
  await montar(page, { status: 500, body: { error: 'x' } });
  await page.addInitScript((token) => sessionStorage.setItem('pending_invitacion', token), TOKEN);
  await page.goto('/login');
  await expect(page).toHaveURL(new RegExp(`/invitacion\\?token=${encodeURIComponent(TOKEN)}`), { timeout: 30_000 });
});

test('el enlace ya usado, con la cuenta abierta: entra al estudio que invitó, no al de siempre', async ({ page }) => {
  await montar(page, { status: 200, body: { vinculadas: 0, yaEra: true, estudioId: 'studio-invita' } }, { yaVinculada: true });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.getByTestId('invitacion-entrar').click({ timeout: 30_000 });
  await expect(page.getByTestId('elegir-estudio').getByRole('heading')).toHaveText('Ya formas parte de Estudio Invita', { timeout: 30_000 });
});

test('el enlace ya usado, sin sesión: el inicio de sesión se lleva el enlace', async ({ page }) => {
  await montar(page, UNIDA, { yaVinculada: true, sinSesion: true });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await expect(page.getByTestId('invitacion-entrar')).toHaveCount(0);
  await page.getByTestId('invitacion-ya-tengo-cuenta').click({ timeout: 30_000 });
  await expect(page).toHaveURL(new RegExp(`/login\\?token=${encodeURIComponent(TOKEN)}`), { timeout: 30_000 });
});

test('si no se pueden leer los estudios, se dice en vez de seguir al de siempre', async ({ page }) => {
  await montar(page, UNIDA, { estudios: [] });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });
  await expect(page.getByTestId('elegir-estudio-sin-lista')).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/invitacion\?estudio=studio-invita/);
});

test('verificación en dos pasos: pide el código y vuelve a la invitación', async ({ page }) => {
  await montar(page, { status: 401, body: { error: 'Escribe primero el código.' } }, { dobleFactor: true });
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });
  await page.waitForURL(/\/verificar-acceso\?/, { timeout: 30_000 });
  expect(new URL(page.url()).searchParams.get('volver')).toBe(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
});

test('verificación en dos pasos en un navegador recordado: se une sin pedir el código', async ({ page }) => {
  await montar(page, [{ status: 401, body: { error: 'Escribe primero el código.' } }, UNIDA], { dobleFactor: true });
  await page.route('**/api/auth/dispositivo-confianza/usar', route => json(route, { confiada: true, nueva: true }));
  await page.goto(`/invitacion?token=${encodeURIComponent(TOKEN)}`);
  await page.getByTestId('invitacion-aceptar').click({ timeout: 30_000 });
  await expect(page.getByTestId('elegir-estudio')).toBeVisible({ timeout: 30_000 });
});
