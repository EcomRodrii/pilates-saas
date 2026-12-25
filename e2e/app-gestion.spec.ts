import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';

// «Mi estudio» dentro de la app Tentare (7-dic-2026): quien administra cambia su perfil,
// su horario y sus clases. Cada escritura se cuenta: «no mintió» sin haber escrito no vale.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 150_000 });

const foto = async (page: Page, nombre: string) => {
  if (process.env.CAPTURAS) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` }); }
};
const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

/** Cuenta las escrituras en una tabla; con `falla`, el servidor dice que no. */
async function contar(page: Page, tabla: string, falla = false) {
  const n = { escrituras: 0 };
  await page.route(`**/rest/v1/${tabla}**`, (r) => {
    if (r.request().method() === 'GET') return r.fallback();
    n.escrituras++;
    return falla ? json(r, { message: 'no', code: '42501' }, 403) : json(r, [{ id: STUDIO_ID }], r.request().method() === 'POST' ? 201 : 200);
  });
  return n;
}

/**
 * El navegador, a las 10:30 UTC de hoy (mediodía en Madrid, invierno y verano). La clase se crea para las 23:55 y la app
 * rechaza, con razón, una hora que ya ha pasado: con el reloj del CI, estas pruebas caían cada noche de 23:55 a 24:00.
 */
async function aMediodia(page: Page) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  await page.clock.setFixedTime(new Date(`${hoy}T10:30:00Z`));
}

test('ve su ficha como los clientes y añade una clase desde ella', async ({ page }) => {
  await aMediodia(page);
  await montar(page);
  const n = await contar(page, 'sesiones');
  await page.goto('/app/gestion');
  await expect(page.getByRole('heading', { name: 'Pilates Centro' })).toBeVisible({ timeout: 90_000 });
  await foto(page, 'g1-ficha');
  await page.getByRole('link', { name: 'Añadir clase' }).click();
  await page.getByLabel('Hora').fill('23:55');
  await foto(page, 'g3-nueva');
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page.getByText('Clase creada.')).toBeVisible();
  expect(n.escrituras).toBeGreaterThan(0);
});

test('si el servidor rechaza la clase, no dice que está creada', async ({ page }) => {
  await aMediodia(page);
  await montar(page);
  const n = await contar(page, 'sesiones', true);
  await page.goto('/app/gestion?v=nueva');
  await page.getByLabel('Hora').fill('23:55', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page.locator('.ges-error')).toBeVisible();
  await expect(page.getByText('Clase creada.')).toHaveCount(0);
  expect(n.escrituras).toBeGreaterThan(0);
});

test('edita presentación y visibilidad sobre la propia ficha', async ({ page }) => {
  await montar(page);
  const estudio = await contar(page, 'studios');
  await page.goto('/app/gestion');
  await page.getByRole('button', { name: 'Añadir presentación' }).click({ timeout: 90_000 });
  await page.getByLabel('Presentación').fill('Grupos pequeños.');
  await foto(page, 'g2-editando');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Grupos pequeños.')).toBeVisible();
  await page.getByRole('switch', { name: 'Salir en la app Tentare' }).click();
  await expect.poll(() => estudio.escrituras).toBeGreaterThan(1);
});

test('una clase se ve como la ve el cliente, con sus botones', async ({ page }) => {
  await montar(page);
  await page.goto('/app/gestion?v=ver&id=ses-5');
  await expect(page.getByRole('link', { name: 'Hora o cancelar' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('reservar')).toHaveCount(0);
  await foto(page, 'g4-clase');
});

test('la portada del estudio no se le pone a una clase sin foto propia', async ({ page }) => {
  await montar(page);
  await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, imagen_bienvenida_url: '/banner-del-estudio.webp' }));
  await page.goto('/app/gestion');
  const portada = page.locator('.dsc-portada');
  await expect(portada).toHaveAttribute('style', /banner-del-estudio/, { timeout: 90_000 });
  await page.goto('/app/gestion?v=ver&id=ses-5');
  await expect(page.getByRole('link', { name: 'Hora o cancelar' })).toBeVisible({ timeout: 90_000 });
  await expect(portada).toHaveAttribute('style', /por-defecto/);
});

test('cancelar una clase con gente pide confirmación antes de escribir', async ({ page }) => {
  await montar(page);
  const n = await contar(page, 'sesiones');
  await contar(page, 'reservas');
  await page.goto('/app/gestion?v=clase&id=ses-5');
  await page.getByRole('button', { name: 'Cancelar clase' }).click({ timeout: 90_000 });
  await expect(page.getByText(/No se puede deshacer/)).toBeVisible();
  expect(n.escrituras).toBe(0);
  await foto(page, 'g6-cancelar');
  await page.getByRole('button', { name: 'Sí, cancelar la clase' }).click();
  await expect(page.getByText(/Clase cancelada\./)).toBeVisible();
  expect(n.escrituras).toBeGreaterThan(0);
});
