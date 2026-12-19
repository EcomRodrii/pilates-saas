import { test, expect } from '@playwright/test';
import { SLUG, montarReferencia } from './referencia-datos';

// El movimiento entre pantallas: se piden las animaciones que el navegador está ejecutando durante la navegación (en un
// solo fotograma no se ven), y que las hojas de la cabecera sigan quedando por encima de todo.
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 402, height: 874 } });

test.beforeEach(async ({ page }) => {
  await montarReferencia(page);
  await page.addInitScript(() => {
    localStorage.setItem('tentare:capa-global', '1');
    const w = window as unknown as { movimientos: string[] };
    w.movimientos = [];
    const mirar = () => {
      for (const a of document.getAnimations()) {
        const n = (a as CSSAnimation).animationName;
        if (n?.startsWith('app-') && !w.movimientos.includes(n)) w.movimientos.push(n);
      }
      requestAnimationFrame(mirar);
    };
    mirar();
  });
});

const movimientos = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { movimientos: string[] }).movimientos);

test('entrar en una pantalla desliza desde la derecha y volver la devuelve', async ({ page }) => {
  await page.goto('/app/cuenta');
  await page.getByRole('link', { name: 'Información personal' }).click({ timeout: 60_000 });
  await expect.poll(() => movimientos(page), { timeout: 60_000 }).toContain('app-entra-derecha');
  await page.getByRole('link', { name: 'Volver' }).click();
  await expect.poll(() => movimientos(page), { timeout: 60_000 }).toContain('app-sale-derecha');
});

test('cambiar de sección del estudio también desliza, y la hoja de la «i» sigue por encima', async ({ page }) => {
  await page.goto(`/portal/${SLUG}`);
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Clases' }).click({ timeout: 60_000 });
  await expect.poll(() => movimientos(page), { timeout: 60_000 }).toContain('app-entra-derecha');
  await page.getByRole('button', { name: /^Más opciones/ }).click();
  const cuenta = page.getByRole('dialog').getByRole('link', { name: 'Tu cuenta' });
  await expect(cuenta).toBeVisible();
  await cuenta.click({ trial: true });
});
