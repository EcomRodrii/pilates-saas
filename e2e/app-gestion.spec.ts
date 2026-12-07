import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, STUDIO_ID } from './panel-sembrado';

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

test('el menú, el horario y crear una clase', async ({ page }) => {
  await montar(page);
  const n = await contar(page, 'sesiones');
  await page.goto('/app/gestion');
  await expect(page.getByRole('heading', { name: 'Pilates Centro' })).toBeVisible({ timeout: 90_000 });
  await foto(page, 'g1-menu');
  await page.getByRole('link', { name: /Horario/ }).click();
  await expect(page.getByRole('heading', { name: 'Horario' })).toBeVisible();
  await foto(page, 'g2-horario');
  await page.getByRole('link', { name: 'Añadir clase' }).click();
  await page.getByLabel('Hora').fill('23:55');
  await foto(page, 'g3-nueva');
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page.getByText('Clase creada.')).toBeVisible();
  expect(n.escrituras).toBeGreaterThan(0);
});

test('si el servidor rechaza la clase, no dice que está creada', async ({ page }) => {
  await montar(page);
  const n = await contar(page, 'sesiones', true);
  await page.goto('/app/gestion?v=nueva');
  await page.getByLabel('Hora').fill('23:55', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page.locator('.ges-error')).toBeVisible();
  await expect(page.getByText('Clase creada.')).toHaveCount(0);
  expect(n.escrituras).toBeGreaterThan(0);
});

test('perfil y tipos de clase', async ({ page }) => {
  await montar(page);
  const estudio = await contar(page, 'studios');
  await page.route('**/rest/v1/tipos_clase**', (r) => json(r, [
    { id: 'tc-reformer', studio_id: STUDIO_ID, nombre: 'Reformer', duracion_minutos: 50, nivel: 'TODOS', color: '#7FB2E5' },
  ]));
  const tipos = await contar(page, 'tipos_clase');
  await page.goto('/app/gestion?v=perfil');
  await expect(page.getByText('Tu perfil en la app Tentare')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('switch', { name: 'Salir en la app Tentare' })).toBeVisible();
  await foto(page, 'g4-perfil');
  await page.getByRole('switch', { name: 'Salir en la app Tentare' }).click();
  await expect.poll(() => estudio.escrituras).toBeGreaterThan(0);

  await page.goto('/app/gestion?v=clases');
  await expect(page.getByRole('link', { name: /Reformer/ })).toBeVisible({ timeout: 90_000 });
  await foto(page, 'g5-clases');
  await page.getByRole('link', { name: 'Nuevo tipo de clase' }).click();
  await page.getByLabel('Nombre').fill('Barre suave');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Guardado.')).toBeVisible();
  expect(tipos.escrituras).toBeGreaterThan(0);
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
