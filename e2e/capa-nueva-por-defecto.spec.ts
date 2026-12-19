import { test, expect } from '@playwright/test';
import { SLUG } from './socia-completa';
import { montarReferencia } from './referencia-datos';

// Lo que ve una alumna sin nada en el móvil: la app tiene un solo diseño.

test.use({ serviceWorkers: 'block', viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });

test('el Inicio global y la app del estudio salen con el diseño de la app', async ({ page }) => {
  await montarReferencia(page);
  await page.goto('/app/inicio');
  await expect(page.getByRole('heading', { name: /Lucía/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('heading', { name: 'Tus estudios' })).toBeVisible();

  await page.goto(`/portal/${SLUG}`);
  await expect(page.locator(".student-app[data-capa='nueva']")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('tab', { name: 'Clases' }).or(page.getByRole('link', { name: 'Clases' })).first()).toBeVisible();
});
