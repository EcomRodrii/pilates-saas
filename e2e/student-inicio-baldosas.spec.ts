import { test, expect, type Page } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// Los accesos de Inicio («My Space»): Actividad · Mi bono · Favoritos · Instructores · Amigas · Perfil. Reservar y
// Comunidad son pestañas de la cabecera del estudio.

test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

const INICIO = `/portal/${SLUG}`;
const CONVERSACIONES = '/api/public/mensajeria/conversaciones';

const baldosas = (page: Page) => page.getByRole('navigation', { name: 'Accesos rápidos' }).getByRole('link');

test('los accesos de Inicio, en su orden, y cada uno lleva a su sitio', async ({ page }) => {
  const a = await sembrarSociaCompleta(page, { posts: 1 });
  await page.goto(INICIO);

  await expect(baldosas(page)).toHaveCount(6, { timeout: 60_000 });
  const titulos = ['Actividad', 'Mi bono', 'Favoritos', 'Instructores', 'Amigas', 'Perfil'];
  const destinos = ['mis-reservas', 'bonos', 'reservar?filtro=Favoritas', 'instructoras', 'amigas', 'perfil'];
  for (const [i, titulo] of titulos.entries()) {
    await expect(baldosas(page).nth(i)).toHaveAttribute('href', `${INICIO}/${destinos[i]}`);
    // Que ningún título parta en dos líneas a 390 px.
    const t = baldosas(page).nth(i).getByText(titulo, { exact: true });
    const alto = await t.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
    expect(Math.round(alto), `«${titulo}» parte en dos líneas`).toBe(1);
  }

  // Comunidad: el tablón del estudio, en su pestaña.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Comunidad' }).click();
  await expect(page).toHaveURL(`${INICIO}/comunidad`, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Tu Wellness Club' })).toBeAttached({ timeout: 30_000 });
  await expect(page.getByText('Publicación 1 del estudio.')).toBeVisible();
  expect(a.llamadas()['/api/public/comunidad/posts']).toBeGreaterThan(0);

  await page.goto(INICIO);
  await baldosas(page).nth(1).click();
  await expect(page).toHaveURL(`${INICIO}/bonos`, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Mis membresías' })).toBeVisible({ timeout: 30_000 });

  await page.goto(INICIO);
  await baldosas(page).nth(2).click();
  await expect(page).toHaveURL(`${INICIO}/reservar?filtro=Favoritas`, { timeout: 30_000 });
  expect(a.sinMockear()).toEqual([]);
});

test('Inicio no pide las conversaciones, y el tablón solo para las pestañas de la cabecera', async ({ page }) => {
  const a = await sembrarSociaCompleta(page);
  await page.goto(INICIO);
  await expect(baldosas(page)).toHaveCount(6, { timeout: 60_000 });
  // Con el saludo ya pintado y los datos de Inicio cargados (los accesos salen con ellos).
  await expect(page.getByRole('heading', { name: /^(Hola|Buen)/ })).toBeVisible({ timeout: 30_000 });
  expect(a.llamadas()[CONVERSACIONES] ?? 0).toBe(0);
  // La cabecera del estudio lo pide para saber si hay pestaña «Eventos»: como mucho una por cada quien la usa.
  expect(a.llamadas()['/api/public/comunidad/posts'] ?? 0).toBeLessThanOrEqual(2);
  expect(a.sinMockear()).toEqual([]);
});
