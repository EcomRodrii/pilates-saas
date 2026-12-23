import { test, expect } from '@playwright/test';
import { SLUG } from './socia-completa';
import { montarReferencia } from './referencia-datos';
import { sembrarSociaCompleta } from './socia-completa';
import { pruebasDePresentacion } from './reservar-presentacion-casos';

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

// Un estudio que publicó su tema ANTES de que la app nueva pintara lo elegido en «Apariencia» (slug sembrado
// `tentare-heredado`: tiene Carbón + Editorial y un color) no cambia de aspecto por el despliegue: la app sigue
// sin leer nada de eso hasta que vuelva a publicar. El contrario, `tentare-carbon`, sí lo pinta.
test('un estudio con un tema publicado antes del corte no cambia de aspecto', async ({ page }) => {
  await sembrarSociaCompleta(page, { relojMadrid: true });
  const variables = async (slug: string) => {
    await page.goto(`/portal/${slug}`);
    const app = page.locator(".student-app[data-capa='nueva']").first();
    await expect(app).toBeVisible({ timeout: 90_000 });
    return app.evaluate((el) => ['--studio-background', '--studio-accent', '--studio-font-sans', '--noche-texto']
      .map((v) => getComputedStyle(el).getPropertyValue(v).trim()));
  };
  expect(await variables('tentare-heredado')).toEqual(['', '', '', '']);
  const aplicado = await variables('tentare-carbon');
  expect(aplicado[0]).not.toBe('');
  expect(aplicado[3]).not.toBe('');
});

// La tarjeta de clase de /reservar con la capa nueva (la de producción) y la presentación que elige el estudio.
// Fuera de este job ya corren desde `reservar-presentacion.spec.ts`.
if (process.env.E2E_CAPA_DEFECTO === '1') pruebasDePresentacion();
