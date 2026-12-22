import { test, expect, type Page, type Route } from '@playwright/test';
import { ir, montar } from './panel-sembrado';

// Panel nuevo › Comunidad: la lista, crear, y la publicación abierta en el lateral. Cada camino de
// fallo lleva su contador: «sigue igual» no vale si la pantalla no llegó a pedir nada.
// Con CAPTURAS=<carpeta> guarda las pantallas. Datos inventados.

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 150_000 });

const base = {
  studio_id: 'studio-test', autor_id: 'auth-e2e-duena', autor_nombre: 'Cloe', autor_inicial: 'C', likes: 0, comentarios_count: 0,
  fijado: false, audiencia: 'TODAS', imagen_url: null as string | null, tipo: 'TEXTO', evento_fecha: null as string | null,
  evento_aforo: null as number | null, evento_lugar: null as string | null, visible_fuera: false,
};
const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const POSTS = [
  { ...base, id: 'post-1', texto: 'Mañana cerramos a las 14:00 por formación del equipo.', fijado: true, likes: 3, creado_en: hace(1) },
  { ...base, id: 'post-2', texto: 'Abrimos un grupo de reformer los sábados.', visible_fuera: true, likes: 17, creado_en: hace(26), imagen_url: '/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp' },
  { ...base, id: 'post-3', texto: 'Taller de suelo pélvico', tipo: 'EVENTO', evento_fecha: new Date(Date.now() + 5 * 86_400_000).toISOString(), evento_aforo: 10, audiencia: 'BONO', creado_en: hace(80) },
];

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
const captura = (page: Page, nombre: string) =>
  process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, animations: 'disabled' }) : Promise.resolve();

async function abrir(page: Page, estado = 500) {
  const n = { publicar: [] as Record<string, unknown>[], borrar: 0, fuera: 0 };
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: true }));
  await page.route('**/rest/v1/posts_comunidad**', (r) => json(r, POSTS));
  await page.route((u) => u.pathname === '/api/comunidad/seguidores', (r) => json(r, { total: 18 }));
  await page.route((u) => u.pathname === '/api/comunidad/posts', (r) => {
    n.publicar.push(r.request().postDataJSON());
    return json(r, {}, estado);
  });
  await page.route((u) => u.pathname.startsWith('/api/comunidad/posts/'), (r) => {
    if (r.request().method() === 'DELETE') n.borrar++; else n.fuera++;
    return estado === 204 ? r.fulfill({ status: 204 }) : json(r, { error: 'No se ha podido.' }, estado);
  });
  await ir(page, 'comunidad');
  await expect(page.locator('[data-post]')).toHaveCount(3, { timeout: 90_000 });
  return n;
}

const fila = (page: Page, id: string) => page.locator(`[data-post="${id}"]`);
const cajon = (page: Page) => page.getByRole('dialog', { name: 'Publicación' });

test('lista con filtros y búsqueda, y publicar manda lo elegido', async ({ page }) => {
  const n = await abrir(page);
  await captura(page, 'real-lista');
  await page.getByRole('button', { name: 'Eventos', exact: true }).click();
  await expect(page.locator('[data-post]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Todas', exact: true }).click();
  await page.getByLabel('Buscar publicaciones').fill('reformer');
  await expect(page.locator('[data-post]')).toHaveCount(1);
  await page.getByLabel('Buscar publicaciones').fill('');

  await page.getByRole('button', { name: 'Crear publicación' }).click();
  const ventana = page.getByRole('dialog', { name: 'Crear publicación' });
  await expect(ventana.getByRole('button', { name: 'Publicar' })).toBeDisabled();
  await ventana.getByLabel('Texto de la publicación').fill('Grupo nuevo los sábados.');
  await ventana.getByLabel('Quién lo ve').selectOption('BONO');
  await ventana.getByLabel('Quién lo ve').selectOption('TODAS');
  await captura(page, 'real-crear');
  await ventana.getByLabel('Quién lo ve').selectOption('BONO');
  await ventana.getByRole('button', { name: 'Publicar' }).click();
  await expect.poll(() => n.publicar.length).toBe(1);
  expect(n.publicar[0]).toMatchObject({ texto: 'Grupo nuevo los sábados.', audiencia: 'BONO', tipo: 'TEXTO', visibleFuera: false });
  // El servidor ha dicho que no: no se queda pintada como publicada.
  await expect(page.locator('[data-post]')).toHaveCount(3);
});

test('si el servidor dice que no, ni se borra ni deja de verse fuera', async ({ page }) => {
  const n = await abrir(page);
  await fila(page, 'post-2').click();
  await captura(page, 'real-publicacion');
  await cajon(page).getByRole('button', { name: 'Dejar de enseñar fuera' }).click();
  await expect.poll(() => n.fuera).toBe(1);
  await expect(page.getByText('No se ha podido quitar de fuera. Inténtalo otra vez.')).toBeVisible();
  await expect(cajon(page).getByRole('button', { name: 'Dejar de enseñar fuera' })).toBeVisible();

  await cajon(page).getByRole('button', { name: 'Borrar' }).click();
  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect.poll(() => n.borrar).toBe(1);
  await expect(page.locator('[data-post]')).toHaveCount(3);
});

test('cuando el servidor lo confirma, deja de verse fuera y se borra', async ({ page }) => {
  const n = await abrir(page, 204);
  await fila(page, 'post-2').click();
  await cajon(page).getByRole('button', { name: 'Dejar de enseñar fuera' }).click();
  await expect(cajon(page).getByRole('button', { name: 'Dejar de enseñar fuera' })).toHaveCount(0);
  await cajon(page).getByRole('button', { name: 'Borrar' }).click();
  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(page.locator('[data-post]')).toHaveCount(2);
  expect(n).toMatchObject({ fuera: 1, borrar: 1 });
});

test('editar desde el menú de la fila abre la ventana con lo que tenía', async ({ page }) => {
  await abrir(page);
  await fila(page, 'post-3').getByRole('button', { name: 'Acciones de la publicación' }).click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const ventana = page.getByRole('dialog', { name: 'Editar publicación' });
  await expect(ventana.getByLabel('Texto de la publicación')).toHaveValue('Taller de suelo pélvico');
  await expect(ventana.getByLabel('Aforo')).toHaveValue('10');
  await expect(ventana.getByLabel('Quién lo ve')).toHaveValue('BONO');
});

test('en el móvil la lista y la ventana caben sin desplazar de lado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(page, 'real-movil');
  await page.getByRole('button', { name: 'Crear publicación' }).click();
  await expect(page.getByRole('dialog', { name: 'Crear publicación' }).getByRole('button', { name: 'Publicar' })).toBeVisible();
  await captura(page, 'real-movil-crear');
});
