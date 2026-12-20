import { test, expect } from '@playwright/test';
import { SLUG } from './socia-completa';
import { montarReferencia } from './referencia-datos';
import { sembrarSociaCompleta } from './socia-completa';

// El modo de SALIDA: lo que ve una alumna sin `?nueva` y sin nada en el móvil (localStorage vacío).
//
// La capa nueva va encendida de serie (18-dic-2026). La suite e2e del diseño anterior corre con
// NEXT_PUBLIC_APP_CAPA_GLOBAL=off (regresión del modo viejo, aparte); ESTA spec corre en su propio job de CI
// (`e2e-capa-defecto`) con la variable VACÍA y solo ahí (E2E_CAPA_DEFECTO=1). Ninguna prueba el modo por defecto con
// `?nueva=1` ni localStorage: eso sería probar el interruptor, no el valor de serie.
//
// Límite: el job usa `next dev` (la variable se lee en ejecución). Un build de producción incrusta la variable al compilar;
// la lógica es la misma función (`decidirCapaGlobal`), probada aparte en lib/app-nativa/capa-global.test.ts.

test.skip(process.env.E2E_CAPA_DEFECTO !== '1', 'Solo en el job de CI «capa nueva por defecto» (E2E_CAPA_DEFECTO=1)');
test.use({ serviceWorkers: 'block', viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });

test('el entorno del job no fuerza la capa: variable vacía y nada en el móvil', async ({ page }) => {
  expect((process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL ?? '').trim()).toBe('');
  await montarReferencia(page);
  await page.goto('/app/inicio');
  expect(await page.evaluate(() => localStorage.getItem('tentare:capa-global'))).toBeNull();
  expect(new URL(page.url()).searchParams.has('nueva')).toBe(false);
});

test('sin ?nueva ni localStorage: el Inicio global y la app del estudio salen con el diseño nuevo', async ({ page }) => {
  await montarReferencia(page);
  await page.goto('/app/inicio');
  await expect(page.getByRole('heading', { name: /Lucía/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('heading', { name: 'Tus estudios' })).toBeVisible();

  await page.goto(`/portal/${SLUG}`);
  await expect(page.locator(".student-app[data-capa='nueva']")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('tab', { name: 'Clases' }).or(page.getByRole('link', { name: 'Clases' })).first()).toBeVisible();
  // Nada se ha escrito en el móvil: es el valor de serie, no un interruptor pulsado.
  expect(await page.evaluate(() => localStorage.getItem('tentare:capa-global'))).toBeNull();
});

test('control: ?nueva=0 sigue apagándola en ese móvil (el modo viejo es alcanzable)', async ({ page }) => {
  await montarReferencia(page);
  await page.goto(`/portal/${SLUG}?nueva=0`);
  await expect(page.locator('.student-app')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(".student-app[data-capa='nueva']")).toHaveCount(0);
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
