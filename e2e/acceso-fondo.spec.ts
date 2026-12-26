import { test, expect, type Page } from '@playwright/test';

// Lo que hay DETRÁS de las pantallas de acceso y de alta (components/auth/fondo-acceso.css).
//
// Safari pinta con el color de `html`/`body` la franja de la hora, la que queda detrás de su barra y lo que asoma al estirar la
// página. Con el marco oscuro y el crema de la web detrás salían dos bandas claras en el iPhone, encima del logo y debajo de la
// tarjeta (26-dic-2026). Esas franjas no salen en una captura de Playwright: se comprueba el color del que se pintan.

const OSCURO_LOGIN = 'rgb(18, 22, 27)';
const OSCURO_ALTA = 'rgb(10, 10, 10)';
const CLARO = 'rgb(247, 247, 247)';

const detras = (page: Page) =>
  page.evaluate(() => [document.documentElement, document.body].map(e => getComputedStyle(e).backgroundColor));

test('el login lleva su fondo oscuro hasta los bordes, y con él cambia al entrar con un código', async ({ page }) => {
  await page.goto('/login?login=nuevo');
  await expect(page.locator('.ln-panel:not([inert])').getByRole('heading', { name: 'Inicia sesión' })).toBeVisible({ timeout: 30_000 });
  expect(await detras(page)).toEqual([OSCURO_LOGIN, OSCURO_LOGIN]);

  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta de equipo' })).toBeVisible();
  expect(await detras(page)).toEqual([OSCURO_LOGIN, OSCURO_LOGIN]);

  // «Entrar con un código» lleva el marco claro, en la misma dirección.
  await page.locator('.ln-panel:not([inert])').getByRole('button', { name: 'Inicia sesión' }).click();
  await page.getByTestId('login-con-codigo').click();
  await expect(page.getByRole('heading', { name: 'Entrar con un código' })).toBeVisible();
  expect(await detras(page)).toEqual([CLARO, CLARO]);
});

test('con la ventana baja, «Crear cuenta» enseña el logo y el título, no la mitad de la tarjeta', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/login?login=nuevo');
  const crear = page.getByRole('button', { name: 'Crear cuenta', exact: true });
  await expect(crear).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  await crear.click();
  await expect(page.locator('.ln-panel:not([inert]) input[type="email"]')).toBeFocused();
  await expect(page.locator('.ln-logo')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta de equipo' })).toBeInViewport({ ratio: 1 });
});

test.describe('antes de que llegue el JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const [ruta, color] of [['/login?login=nuevo', OSCURO_LOGIN], ['/crear-estudio?alta=nueva&login=nuevo', OSCURO_ALTA]] as const) {
    test(`${ruta.split('?')[0]} ya carga con su fondo, sin bandas claras`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page.locator('html')).toHaveCSS('background-color', color, { timeout: 30_000 });
      await expect(page.locator('body')).toHaveCSS('background-color', color);
    });
  }
});
