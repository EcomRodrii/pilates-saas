import { test, expect } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// «Mes a mes»: quién ha pagado la cuota del mes y marcarlo; un «no» del servidor no la da por pagada.
test.describe.configure({ timeout: 480_000 });

test('se ve cada cuota del mes y un no del servidor la deja sin pagar', async ({ page }) => {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ json: { panelNuevo: true, shellNuevo: true } }));
  let intentos = 0;
  await page.route('**/api/cobros/marcar-cobrado', (r) => { intentos++; return r.fulfill({ status: 403, json: { error: 'Tu rol no puede registrar cobros' } }); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await ir(page, 'cobros?tab=mes');
  const seccion = page.getByRole('region', { name: 'Cuotas mes a mes' });
  await expect(seccion).toBeVisible({ timeout: 300_000 });
  await expect(seccion.getByRole('listitem').first()).toBeVisible();
  const meses = await seccion.getByLabel('Mes', { exact: true }).locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  // La siembra tiene recibos sin cobrar: se busca el mes que los tenga.
  let boton = seccion.getByRole('button', { name: /^Marcar pagado a/ }).first();
  for (const m of meses) {
    await seccion.getByLabel('Mes', { exact: true }).selectOption(m);
    boton = seccion.getByRole('button', { name: /^Marcar pagado a/ }).first();
    if (await boton.count()) break;
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/cobros-mes.png', clip: { x: 220, y: 0, width: 1220, height: 460 } });
  await boton.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bizum' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Tu rol no puede registrar cobros' })).toBeVisible();
  await expect(boton).toBeVisible();
  expect(intentos).toBeGreaterThan(0);
});
