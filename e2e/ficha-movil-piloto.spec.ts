import { test, expect, type Page } from '@playwright/test';
import { montar, ir, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';

// Piloto de la ficha en el teléfono: «Reservar» y «WhatsApp» bajo el nombre, solo en el estudio piloto. Los demás, como
// estaban. Abrir y mirar no escribe nada. Datos inventados.

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

async function abrir(page: Page, studioId: string) {
  await montar(page);
  const escrituras: string[] = [];
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true })));
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/rest\/v1\/(socios|reservas|suscripciones|recibos)/.test(r.url())) escrituras.push(`${r.method()} ${r.url()}`);
  });
  await ir(page, 'clientas/soc-1?completo=1');
  await expect(page.getByTestId('ficha-cliente')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: /María García Fernández/ }).first()).toBeVisible({ timeout: 60_000 });
  return escrituras;
}

test('estudio piloto: las dos acciones bajo el nombre, sin repetirlas, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1');
  const acciones = page.getByTestId('acciones-ficha-movil');
  await expect(acciones.getByRole('button', { name: 'Reservar' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveCount(1);
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    for (const caja of await acciones.locator('a, button').all()) expect((await caja.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  // El resto sigue en «Más acciones».
  await page.getByRole('button', { name: 'Más acciones' }).tap();
  await expect(page.getByRole('menu', { name: 'Más acciones' })).toBeVisible();
  expect(escrituras).toEqual([]);
});

test('otro estudio: la ficha sigue como estaba', async ({ page }) => {
  await abrir(page, STUDIO_ID);
  await expect(page.getByTestId('acciones-ficha-movil')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveCount(1);
});
