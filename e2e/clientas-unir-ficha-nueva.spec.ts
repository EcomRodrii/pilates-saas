import { test, expect } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Un cliente entra en la app y, como su ficha no tenía correo, nace una vacía: el estudio la une a la suya desde Clientes.

test('se sugiere la ficha, se pide confirmación y la unión llega al servidor con las dos fichas', async ({ page }) => {
  await montar(page);
  const uniones: unknown[] = [];
  await page.route('**/api/clientas/unir', async route => {
    if (route.request().method() === 'POST') {
      uniones.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        nuevas: [{ id: 'nueva-1', nombre: 'Amanda García Piqueras', email: 'amanda@example.com', sugerido: 'vieja-1', seguridad: 'media' }],
        candidatas: [{ id: 'vieja-1', nombre: 'Amanda (pendiente)' }, { id: 'vieja-2', nombre: 'Beatriz (pendiente)' }],
        sinCorreo: 2,
      }),
    });
  });
  await ir(page, 'clientas');
  const aviso = page.getByTestId('fichas-por-unir');
  await expect(aviso).toContainText('Un cliente ha entrado con una ficha nueva', { timeout: 60_000 });
  await expect(aviso.getByRole('combobox')).toHaveValue('vieja-1');
  await aviso.getByRole('button', { name: 'Unir', exact: true }).click();
  expect(uniones).toHaveLength(0); // antes de confirmar no escribe nada
  await aviso.getByRole('button', { name: 'Sí, unir' }).click();
  await expect.poll(() => uniones.length).toBeGreaterThan(0);
  expect(uniones[0]).toEqual({ nuevaId: 'nueva-1', destinoId: 'vieja-1' });
});

test('si el servidor dice que no, se explica y no se recarga', async ({ page }) => {
  await montar(page);
  await page.route('**/api/clientas/unir', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"La ficha nueva ya tiene plan, cobros o plazas; no se puede unir sola. Revísala a mano."}' })
    : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ nuevas: [{ id: 'n', nombre: 'Ana', email: 'a@example.com', sugerido: 'v', seguridad: 'alta' }], candidatas: [{ id: 'v', nombre: 'Ana' }], sinCorreo: 1 }) }));
  await ir(page, 'clientas');
  const aviso = page.getByTestId('fichas-por-unir');
  await aviso.getByRole('button', { name: 'Unir', exact: true }).click({ timeout: 60_000 });
  await aviso.getByRole('button', { name: 'Sí, unir' }).click();
  await expect(aviso.getByRole('alert')).toContainText('no se puede unir sola');
});
