import { test, expect, type Page } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// La barra de la cuenta de Tentare en «Mis membresías» y la cara de «Datos personales».
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
test.describe.configure({ timeout: 120_000 });

/** La app nativa con ese bundle id (mismo puente mínimo que `app-de-estudio.spec.ts`). */
async function comoApp(page: Page, bundleId: string) {
  await page.addInitScript((id) => {
    const w = window as unknown as Record<string, unknown>;
    w.CapacitorCustomPlatform = { name: 'ios' };
    w.Capacitor = {
      // Como el puente de verdad: ya está antes de que cargue la web.
      isNativePlatform: () => true, getPlatform: () => 'ios',
      PluginHeaders: [{ name: 'App', methods: [{ name: 'getInfo', rtype: 'promise' }] }],
      nativePromise: (plugin: string, metodo: string) =>
        Promise.resolve(plugin === 'App' && metodo === 'getInfo' ? { id, name: 'App', version: '1.0', build: '1' } : {}),
    };
  }, bundleId);
}

for (const [donde, bundle, barras] of [['la web', null, 1], ['la app «Tentare»', 'app.tentare', 1], ['la app de un estudio', 'app.tentare.luz', 0]] as const) {
  test(`«Mis membresías» en ${donde}: ${barras ? 'con' : 'sin'} la barra de la cuenta de Tentare`, async ({ page }) => {
    await sembrarSociaCompleta(page);
    if (bundle) await comoApp(page, bundle);
    await page.goto(`/portal/${SLUG}/bonos`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('mi-plan-recibos')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('nav.gl-barra')).toHaveCount(barras);
  });
}

test('la cara de «Datos personales» mide lo que dice, no lo que un botón redondo', async ({ page }) => {
  await sembrarSociaCompleta(page);
  await page.goto(`/portal/${SLUG}/perfil/datos`, { waitUntil: 'domcontentloaded' });
  const cara = page.getByTestId('avatar-boton');
  await expect(cara).toBeVisible({ timeout: 60_000 });
  const caja = await cara.boundingBox();
  expect(caja?.width).toBeCloseTo(96, 0);
  expect(caja?.height).toBeCloseTo(96, 0);
});

test('el marco del reto sale como cordón en la tarjeta de identidad, no como un aro liso', async ({ page }) => {
  await sembrarSociaCompleta(page);
  await page.route('**/api/public/perfil-global*', (r) => r.fulfill({ json: { nivel: 12, xp: 1200, xpSiguiente: 1300, pct: 0.4, color: null, marco: 'reto-2026-07', titulo: null, premio: null, retos: ['reto-2026-07'], visible: true } }));
  await page.goto(`/portal/${SLUG}/perfil/identidad`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('tarjeta-identidad').getByTestId('marco-cordon')).toBeVisible({ timeout: 60_000 });
});

test('un marco de nivel sale con su dibujo y el dibujo carga', async ({ page }) => {
  await sembrarSociaCompleta(page);
  await page.route('**/api/public/perfil-global*', (r) => r.fulfill({ json: { nivel: 31, xp: 3100, xpSiguiente: 3200, pct: 0.4, color: null, marco: 'gold', titulo: null, premio: null, retos: [], visible: true } }));
  await page.goto(`/portal/${SLUG}/perfil/identidad`, { waitUntil: 'domcontentloaded' });
  const dibujo = page.getByTestId('tarjeta-identidad').locator('img[src="/marcos/gold.webp"]');
  await expect(dibujo).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => dibujo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(512);
});
