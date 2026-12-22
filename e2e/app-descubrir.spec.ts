import { test, expect } from '@playwright/test';

// «Descubrir» era el buscador antiguo de la app Tentare. Ya solo existe «Buscar»: los enlaces
// viejos llevan allí, con su estudio. Lo que hace Buscar está en app-entrada y app-capa-global.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

test('/app/descubrir lleva a /app/buscar, sin pintar el buscador antiguo', async ({ page }) => {
  let pedidas = 0;
  await page.route('**/api/public/app/descubrir', (r) => {
    pedidas++;
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ estudios: [] }) });
  });
  await page.goto('/app/descubrir');
  await expect(page).toHaveURL(/\/app\/buscar$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Buscar' })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => pedidas).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: '¿Dónde empieza tu ritual?' })).toHaveCount(0);
});

test('el enlace antiguo de un estudio lleva a su ficha nueva', async ({ page }) => {
  let pedidas = 0;
  await page.route('**/api/public/app/descubrir/aurora', (r) => {
    pedidas++;
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({
      estudio: { slug: 'aurora', nombre: 'Estudio Aurora', direccion: null, descripcion: null, ciudad: 'Barcelona', color: '#3E6A82', foto: null },
      clases: [],
    }) });
  });
  await page.goto('/app/descubrir/aurora');
  await expect(page).toHaveURL(/\/app\/buscar\/aurora$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Estudio Aurora' })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => pedidas).toBeGreaterThan(0);
});
