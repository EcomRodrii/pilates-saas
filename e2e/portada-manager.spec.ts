import { test, expect } from '@playwright/test';

// La portada para quien lleva un estudio: el mensaje y las dos salidas. No escribe nada.
test.use({ viewport: { width: 390, height: 844 } });

test('la portada del manager dice su frase y lleva a entrar y a crear el estudio', async ({ page }) => {
  await page.goto('/manager', { waitUntil: 'domcontentloaded' });
  const portada = page.getByTestId('portada-manager');
  await expect(portada).toBeVisible({ timeout: 45_000 });
  await expect(portada.getByText('Tu pasión merece crecer.')).toBeVisible();
  await expect(portada.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login?destino=/manager/hoy');
  await expect(portada.getByRole('link', { name: 'Crear mi estudio' })).toHaveAttribute('href', '/crear-estudio');
  if (process.env.CAPTURA_PORTADA) await page.screenshot({ path: process.env.CAPTURA_PORTADA });
});

test.describe('dentro de la app de iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 TentareApp TentareManager' });
  test('la portada solo ofrece iniciar sesión', async ({ page }) => {
    await page.goto('/manager', { waitUntil: 'domcontentloaded' });
    const portada = page.getByTestId('portada-manager');
    await expect(portada.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login?destino=/manager/hoy', { timeout: 45_000 });
    // El botón está en el HTML hasta que la página sabe que está en la app.
    await expect(portada.getByText('Crear mi estudio')).toHaveCount(0, { timeout: 45_000 });
  });
});
