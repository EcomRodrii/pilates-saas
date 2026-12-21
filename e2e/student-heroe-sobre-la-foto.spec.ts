import { test, expect } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// En Inicio ya no hay texto sobre foto: la próxima clase es una tarjeta con la foto en su cuadro y el texto al lado.
// Antes aquí se medía el contraste AA sobre la foto; ahora se fija que el texto no vuelva a quedar encima de ella
// (el contraste sobre fondo liso lo mide `student-contraste`). El nombre del fichero lo lista el proyecto WebKit.

test('el nombre y la hora de la próxima clase no van encima de su foto', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 393, height: 852 });
  await sembrarSociaCompleta(page, { reservada: true });
  await page.goto(`/portal/${SLUG}`);
  const tarjeta = page.getByRole('region', { name: 'Tu próxima clase' });
  await expect(tarjeta).toBeVisible({ timeout: 60_000 });
  const foto = await tarjeta.getByTestId('foto-clase').boundingBox();
  expect(foto).not.toBeNull();
  for (const selector of ['.tarjeta-clase__nombre', '.tarjeta-clase__cuando']) {
    const t = await tarjeta.locator(selector).boundingBox();
    expect(t, selector).not.toBeNull();
    const solapa = t!.x < foto!.x + foto!.width && t!.x + t!.width > foto!.x && t!.y < foto!.y + foto!.height && t!.y + t!.height > foto!.y;
    expect(solapa, `${selector} está encima de la foto`).toBe(false);
  }
});
