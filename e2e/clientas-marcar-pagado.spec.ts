import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// «Marcar pagado» desde la lista de Clientes: pregunta cómo, lo manda al servidor y no da por cobrado un «no».

async function abrir(page: Page, status: number, cuerpo: unknown) {
  await montar(page);
  const peticiones: { reciboIds: string[]; metodo: string }[] = [];
  await page.route('**/api/cobros/marcar-cobrado', (route) => {
    peticiones.push(route.request().postDataJSON());
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });
  });
  await ir(page, 'clientas');
  const boton = page.getByRole('button', { name: 'Marcar pagado a Laura Martín' });
  await boton.click({ timeout: 60_000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Bizum' }).click();
  return { peticiones, boton };
}

test.setTimeout(120_000);

test('con un sí del servidor, el botón desaparece', async ({ page }) => {
  const { peticiones, boton } = await abrir(page, 200, { resultados: [{ reciboId: 'rec-2', resultado: 'aplicada', selladoOk: true }] });
  await expect(boton).toHaveCount(0);
  expect(peticiones.length).toBeGreaterThan(0);
  expect(peticiones[0]).toMatchObject({ reciboIds: ['rec-2'], metodo: 'BIZUM' });
});

test('con un no, se dice el motivo y sigue pendiente', async ({ page }) => {
  const { peticiones, boton } = await abrir(page, 403, { error: 'Tu rol no puede registrar cobros' });
  await expect(page.getByRole('alert').filter({ hasText: 'Tu rol no puede registrar cobros' })).toBeVisible({ timeout: 15_000 });
  await expect(boton).toBeVisible();
  expect(peticiones.length).toBeGreaterThan(0);
});
