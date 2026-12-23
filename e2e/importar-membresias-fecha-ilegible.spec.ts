import { test, expect, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Importar bonos y membresías: una fecha que no existe (31/11/2026) se leía como celda vacía y un bono
// caducado entraba vigente y con todas sus sesiones. Ahora esa fila no se envía, y se dice cuál y por qué.

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 120_000 });

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

test('una fecha de fin que no existe: la fila no se envía y se ve antes y después', async ({ page }) => {
  await montar(page);
  const enviadas: { rows: { email: string }[] }[] = [];
  // ⚠️ Después de `montar()`: gana la ruta registrada más tarde.
  await page.route((u) => u.pathname === '/api/suscripciones/import', (r) => {
    enviadas.push(r.request().postDataJSON());
    // El servidor rechaza la primera que RECIBE: en el archivo es la 2.
    return json(r, { total: 2, importadas: 1, duplicadas: 0, errores: [{ fila: 1, email: 'bea@example.com', motivo: 'No existe el plan «Bono X» en tu catálogo' }] });
  });
  await ir(page, 'clientas/importar/membresias');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'bonos.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Email;Plan;Sesiones restantes;Fecha de inicio;Fecha de fin',
      'ana@example.com;Bono 10;;20/11/2026;31/11/2026',
      'bea@example.com;Bono X;4;20/11/2026;30/11/2026',
      'eva@example.com;Bono 10;4;20/11/2026;',
      '',
    ].join('\n')),
  });

  const motivo = 'No entiendo la fecha de fin «31/11/2026»: no existe o no es una fecha.';
  await expect(page.locator('table').getByText(motivo)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Importar 2 membresías' }).click();

  await expect(page.getByText('1 membresía importada')).toBeVisible({ timeout: 20_000 });
  expect(enviadas).toHaveLength(1);
  expect(enviadas[0].rows.map((f) => f.email)).toEqual(['bea@example.com', 'eva@example.com']);
  await expect(page.getByText('2 sin importar por errores.')).toBeVisible();
  await expect(page.getByText('Todo limpio.')).toHaveCount(0);
  // Cada motivo, con la fila del archivo.
  await expect(page.getByText(motivo).locator('xpath=ancestor::div[2]')).toContainText('#1');
  await expect(page.getByText('No existe el plan «Bono X» en tu catálogo').locator('xpath=ancestor::div[2]')).toContainText('#2');
});
