import { test, expect } from '@playwright/test';

// La app instalada abre en `/portal/<slug>` (sin barra): tiene que quedar dentro de un service worker, o sin
// conexión sale el error del navegador. Solo contra el build: en `next dev` `RegistroSW` no registra nada.
test.skip(!process.env.CI && process.env.E2E_USA_BUILD !== '1', 'el service worker solo se registra en el build');

test('la portada de la app del estudio queda controlada por el service worker, sin perder el registro de los avisos', async ({ page }) => {
  await page.route('**/rest/v1/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/portal/estudio-prueba');
  await expect.poll(() => page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname).sort()),
  ).toEqual(['/portal/estudio-prueba', '/portal/estudio-prueba/']);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Los avisos siguen en el registro de la barra: es el que encuentra `getRegistration`.
  expect(await page.evaluate(async () =>
    new URL((await navigator.serviceWorker.getRegistration('/portal/estudio-prueba/'))!.scope).pathname,
  )).toBe('/portal/estudio-prueba/');
});
