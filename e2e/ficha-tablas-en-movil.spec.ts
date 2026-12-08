import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Lo contó un estudio (8-dic-2026): en el móvil, las tablas de la ficha se cortaban por la derecha y no se podía
// leer el estado. Aquí se mide: nada de la tabla queda fuera de su caja.
test.use({ viewport: { width: 360, height: 780 } });
test.describe.configure({ timeout: 120_000 });

async function sinRecortes(page: Page, pestana: 'Reservas' | 'Pagos') {
  await page.getByRole('tab', { name: pestana, exact: true }).click();
  const tabla = page.locator('table').first();
  await expect(tabla.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
  const sobra = await tabla.evaluate((t) => t.scrollWidth - (t.parentElement as HTMLElement).clientWidth);
  expect(sobra, `la tabla de ${pestana} se sale ${sobra}px`).toBeLessThanOrEqual(1);
}

test('las reservas y los pagos de una ficha se ven enteros en el móvil', async ({ page }) => {
  await montar(page);
  await ir(page, 'clientas/soc-1');
  await sinRecortes(page, 'Reservas');
  await sinRecortes(page, 'Pagos');
});
