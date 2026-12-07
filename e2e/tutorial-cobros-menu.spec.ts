import { test, expect } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Con el menú nuevo las pestañas de Cobros están en el menú lateral y las de la pantalla, ocultas: el paso del
// tutorial que las señala no encontraba nada (Sentry «no se encontró cobros-secciones»).
test.describe.configure({ timeout: 480_000 });

test('con las vistas en el menú, «cobros-secciones» tiene un control visible', async ({ page }) => {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ json: { panelNuevo: true, shellNuevo: true } }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await ir(page, 'cobros');
  await page.locator('aside[data-panel-menu] [data-menu-fila]').first().waitFor({ timeout: 300_000 });
  await expect(page.locator('[data-tour="cobros-secciones"]:visible')).toHaveCount(1);
  await expect(page.locator('aside[data-panel-menu] [data-tour="cobros-secciones"]')).toBeVisible();
  await page.screenshot({ path: 'test-results/tutorial-cobros-menu.png' });
});
