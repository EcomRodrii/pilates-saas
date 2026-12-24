import { test, expect, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Importar bonos: un estado que no se reconocía se leía como celda vacía, que significa «activa», y un bono
// terminado volvía a entrar vigente. Aquí se ve qué sale hacia el servidor y qué se dice de lo que no sale.

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 120_000 });

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

test('el estado que no se entiende no se envía; congelado y vencido salen como lo que son', async ({ page }) => {
  await montar(page);
  const enviadas: { rows: { email: string; estado: string | null }[] }[] = [];
  // ⚠️ Después de `montar()`: gana la ruta registrada más tarde.
  await page.route((u) => u.pathname === '/api/suscripciones/import', (r) => {
    enviadas.push(r.request().postDataJSON());
    return json(r, { total: 4, importadas: 4, duplicadas: 0, errores: [] });
  });
  await ir(page, 'clientas/importar/membresias');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'bonos.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Email;Plan;Sesiones restantes;Estado',
      'ana@example.com;Bono 10;4;Activo',
      'bea@example.com;Bono 10;4;Inactiva',
      'eva@example.com;Bono 10;4;Congelada',
      'lia@example.com;Bono 10;;Vencida',
      'sol@example.com;Bono 10;4;',
      '',
    ].join('\n')),
  });

  await expect(page.locator('table').getByText('No sé qué hacer con el estado «Inactiva»')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Importar 4 membresías' }).click();
  await expect(page.getByText('4 membresías importadas')).toBeVisible({ timeout: 20_000 });
  expect(enviadas).toHaveLength(1);
  expect(enviadas[0].rows.map((f) => [f.email, f.estado])).toEqual([
    ['ana@example.com', 'ACTIVA'], ['eva@example.com', 'PAUSADA'], ['lia@example.com', 'EXPIRADA'], ['sol@example.com', null],
  ]);
});
