import { test, expect, type Page } from '@playwright/test';
import { abrirClaseSinSesion, SESION_ID, STUDIO_ID } from './reservar-sin-cuenta';

// ROOM 58 · alta mínima opt-in por estudio. Con datos ficticios y el pago mockeado (ningún cobro, ni Stripe real).
//  · Estudio con `altaMinima`: nombre + correo + privacidad bastan; el teléfono es opcional y no viaja si va vacío.
//  · Estudio sin ella (por defecto): el teléfono sigue siendo obligatorio.
test.use({ timezoneId: 'Europe/Madrid' });
test.setTimeout(180_000);

async function politica(page: Page, altaMinima: boolean) {
  await page.route('**/api/public/politica-alta**', (r) => r.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ exigeMayorDeEdad: false, altaMinima }),
  }));
}

test('por defecto el teléfono sigue siendo obligatorio', async ({ page }) => {
  await politica(page, false);
  await abrirClaseSinSesion(page);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  await page.getByPlaceholder('Nombre y apellido').fill('Marta Ruiz');
  await page.getByPlaceholder('Email').fill('marta.ruiz@example.com');
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeDisabled();
  await page.getByPlaceholder('Móvil').fill('+34 600 123 456');
  await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeEnabled();
});

test('alta mínima: nombre y correo bastan, sin teléfono, y el servidor recibe la petición sin él', async ({ page }) => {
  await politica(page, true);
  let intentos = 0;
  let cuerpo: Record<string, unknown> = {};
  await page.route('**/api/public/checkout-embebido', (r) => {
    intentos += 1;
    cuerpo = r.request().postDataJSON() as Record<string, unknown>;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clientSecret: 'pi_3QeXaMPLe000000000000_secret_ExAmPle0000000000000000' }) });
  });
  await abrirClaseSinSesion(page);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByPlaceholder('Móvil (opcional)')).toBeVisible({ timeout: 15_000 });
  await page.getByPlaceholder('Nombre y apellido').fill('Marta Ruiz');
  await page.getByPlaceholder('Email').fill('marta.ruiz@example.com');
  await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeDisabled(); // falta la privacidad
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeEnabled();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();
  await page.waitForTimeout(1500);
  expect(intentos, 'el pago no llegó a intentarse: el test no prueba nada').toBeGreaterThan(0);
  expect(cuerpo).toMatchObject({ studioId: STUDIO_ID, sesionId: SESION_ID, socioEmail: 'marta.ruiz@example.com', socioNombre: 'Marta Ruiz' });
  expect(String(cuerpo.socioTelefono ?? '')).toBe('');
});

test('alta mínima: un teléfono escrito a medias no se deja pasar', async ({ page }) => {
  await politica(page, true);
  await abrirClaseSinSesion(page);
  await expect(page.getByPlaceholder('Móvil (opcional)')).toBeVisible({ timeout: 30_000 });
  await page.getByPlaceholder('Nombre y apellido').fill('Marta Ruiz');
  await page.getByPlaceholder('Email').fill('marta.ruiz@example.com');
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByPlaceholder('Móvil (opcional)').fill('123');
  await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeDisabled();
});
