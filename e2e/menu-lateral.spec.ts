import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// El menú lateral a sangre (`SHELL_NUEVO`): plegar y desplegar, lo que sale al lado con el menú plegado y el teclado.
test.describe.configure({ timeout: 480_000 });
test.use({ actionTimeout: 30_000 });

async function abrir(page: Page, ruta: string) {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: true }) }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await ir(page, ruta);
  await page.locator('aside[data-panel-menu] [data-menu-fila]').first().waitFor({ timeout: 300_000 });
  await page.waitForTimeout(800);
}
const menu = (page: Page) => page.locator('aside[data-panel-menu]');
const ancho = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim());

test('abierto: filas de 30 px a 12 px del borde, sin hueco, y en una vista solo se rellena la vista', async ({ page }) => {
  await abrir(page, 'cobros?tab=mes');
  const fila = menu(page).getByRole('link', { name: 'Cobros', exact: true });
  const vista = menu(page).locator('[data-acordeon="/cobros"]').getByRole('link', { name: 'Mes a mes' });
  await expect(vista).toHaveAttribute('aria-current', 'page', { timeout: 60_000 });
  await page.waitForTimeout(900);
  const c = (await fila.boundingBox())!;
  expect([Math.round(c.x), Math.round(c.width), Math.round(c.height)]).toEqual([12, 192, 30]);
  const v = (await vista.boundingBox())!;
  expect(Math.round(v.y - (c.y + c.height))).toBe(0);
  expect(await fila.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await vista.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await expect(menu(page).locator('[data-acordeon="/cobros"]').getByRole('link', { name: 'Quién me debe' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/menu-abierto.png' });
  await menu(page).getByRole('link', { name: 'Calendario', exact: true }).hover();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/menu-hover.png' });
});

test('teclado: al enfocar un módulo se despliegan sus vistas', async ({ page }) => {
  await abrir(page, 'dashboard');
  const bloque = menu(page).locator('[data-acordeon="/calendario"]');
  await expect(bloque.locator('[data-sublista]')).not.toHaveAttribute('data-abierta', '');
  // Se llega tabulando, que es lo que pinta el foco visible.
  await menu(page).locator('[data-tour="buscador"]').focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    if (await bloque.locator('a:focus').count()) break;
  }
  await expect(bloque.locator('[data-sublista]')).toHaveAttribute('data-abierta', '');
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'test-results/menu-foco.png' });
  await page.keyboard.press('Tab');
  await expect(bloque.getByRole('link', { name: 'Plazas libres' })).toBeFocused();
});

test('⌘B pliega a 60 px; con el ratón salen la tarjeta de vistas y el rótulo; con el teclado se recorren', async ({ page }) => {
  await abrir(page, 'dashboard');
  expect(await ancho(page)).toBe('220px');
  await page.getByRole('button', { name: 'Contraer el menú' }).hover(); // vive en la cabecera del logo
  await expect(page.getByRole('tooltip')).toContainText('Contraer el menú');
  await page.screenshot({ path: 'test-results/menu-rotulo-plegar.png' });
  await page.keyboard.press('Control+b');
  await expect.poll(() => ancho(page)).toBe('60px');
  await page.mouse.move(700, 500);
  await page.waitForTimeout(600);
  const cobros = menu(page).getByRole('link', { name: 'Cobros', exact: true });
  const c = (await cobros.boundingBox())!;
  expect([Math.round(c.x), Math.round(c.width), Math.round(c.height)]).toEqual([14, 32, 30]);
  // El logo, centrado en la columna.
  const logo = (await page.getByRole('button', { name: 'Ampliar el menú' }).boundingBox())!;
  expect(Math.round(logo.x + logo.width / 2)).toBe(30);
  await page.screenshot({ path: 'test-results/menu-plegado.png' });

  await cobros.hover();
  const tarjeta = page.locator('[data-menu-flotante="tarjeta"]');
  await expect(tarjeta.getByRole('link')).toHaveText(['Cobros', 'Mes a mes', 'Cobrado', 'Facturas', 'Historial']);
  await page.waitForTimeout(400);
  expect(Math.round((await tarjeta.boundingBox())!.x)).toBe(65);
  await page.screenshot({ path: 'test-results/menu-tarjeta.png' });
  // El ratón cruza el hueco hasta la tarjeta sin que se cierre.
  await tarjeta.getByRole('link', { name: 'Facturas' }).hover();
  await page.waitForTimeout(400);
  await expect(tarjeta).toBeVisible();
  await page.mouse.move(700, 500);
  await expect(tarjeta).toHaveCount(0);

  await menu(page).getByRole('link', { name: 'Centro de Control' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Centro de Control');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/menu-rotulo.png' });

  await page.mouse.move(700, 500);
  await menu(page).locator('[data-tour="buscador"]').focus();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    if (await cobros.evaluate((e) => e === document.activeElement)) break;
  }
  await expect(cobros).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tarjeta.getByRole('link', { name: 'Cobros' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tarjeta.getByRole('link', { name: 'Mes a mes' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tarjeta.getByRole('link', { name: 'Cobrado' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cobros).toBeFocused();
  await expect(tarjeta).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(tarjeta.getByRole('link', { name: 'Cobros' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tarjeta.getByRole('link', { name: 'Mes a mes' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tarjeta.getByRole('link', { name: 'Cobrado' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/tab=cobrado/, { timeout: 60_000 });

  await page.getByRole('button', { name: 'Ampliar el menú' }).click();
  await expect.poll(() => ancho(page)).toBe('220px');
});
