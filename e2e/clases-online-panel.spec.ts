import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Clases online (On Demand), pantalla del panel. La base de datos se simula con un PostgREST de mentira que
// recuerda lo escrito; lo que se prueba es lo que importa: no se anuncia éxito si el servidor dice que no
// (con contador de intentos), un enlace que no es de YouTube no llega a escribirse, y solo se guarda el
// identificador del vídeo.

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

interface Fila { id: string; [k: string]: unknown }

async function baseDeDatos(page: Page) {
  const colecciones: Fila[] = [];
  const videos: Fila[] = [];
  const escritos = { colecciones: [] as unknown[], videos: [] as unknown[], parches: [] as unknown[] };
  const rechazar = { activo: false };
  let activo = false;

  const tabla = (nombre: 'ondemand_colecciones' | 'videos_on_demand', filas: Fila[], guardados: unknown[]) =>
    page.route(`**/rest/v1/${nombre}**`, async (r) => {
      const m = r.request().method();
      if (m === 'GET') return json(r, filas);
      if (rechazar.activo && m !== 'GET') { guardados.push('rechazado'); return json(r, { message: 'nope' }, 403); }
      if (m === 'POST') {
        const cuerpo = r.request().postDataJSON() as Fila;
        const fila = { id: `c-${filas.length + 1}`, publicada: false, plan_ids: [], orden: 0, creado_en: new Date().toISOString(), ...cuerpo };
        guardados.push(cuerpo); filas.push(fila);
        return json(r, [fila], 201);
      }
      if (m === 'PATCH') {
        const cambios = r.request().postDataJSON() as Record<string, unknown>;
        const id = new URL(r.request().url()).searchParams.get('id')?.replace('eq.', '');
        const fila = filas.find((f) => f.id === id);
        escritos.parches.push(cambios);
        if (fila) Object.assign(fila, cambios);
        return json(r, fila ? [fila] : []);
      }
      if (m === 'DELETE') return json(r, []);
      return json(r, []);
    });
  await tabla('ondemand_colecciones', colecciones, escritos.colecciones);
  await tabla('videos_on_demand', videos, escritos.videos);
  await page.route('**/rest/v1/ondemand_autorizadas**', (r) => json(r, []));
  await page.route('**/rest/v1/studios**', (r) => {
    if (r.request().method() === 'PATCH') { activo = (r.request().postDataJSON() as { ondemand_activo: boolean }).ondemand_activo; return json(r, [{ id: 'studio-test' }]); }
    return json(r, { id: 'studio-test', ondemand_activo: activo });
  });
  return { escritos, rechazar, colecciones, videos };
}

test('crear una colección, añadir vídeos y publicarla; un enlace que no es de YouTube no se escribe', async ({ page }) => {
  await montar(page);
  // El panel nuevo es el que ven los estudios: se enciende como en producción.
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }),
  }));
  const bd = await baseDeDatos(page);
  await ir(page, 'ondemand');
  await expect(page.getByRole('heading', { name: 'Clases online', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Aún no tienes colecciones')).toBeVisible();

  await page.getByRole('button', { name: 'Nueva colección' }).click();
  await page.getByLabel('Nombre').fill('Espalda sana');
  await page.getByRole('button', { name: 'Crear y añadir vídeos' }).click();
  await expect(page.getByText('Añadir un vídeo')).toBeVisible();
  expect(bd.escritos.colecciones).toHaveLength(1);
  expect(bd.escritos.colecciones[0]).toMatchObject({ titulo: 'Espalda sana', acceso: 'CUOTA', tipo: 'COLECCION' });

  // Un enlace ajeno: se dice y no se escribe nada.
  await page.getByLabel('Enlace de YouTube').fill('https://example.com/video');
  await page.getByLabel('Título del vídeo').fill('Cuello suelto');
  await expect(page.getByText('Ese enlace no parece de YouTube.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Añadir vídeo' })).toBeDisabled();
  expect(bd.escritos.videos).toHaveLength(0);

  // Uno bueno: se guarda solo el identificador.
  await page.getByLabel('Enlace de YouTube').fill('https://youtu.be/dQw4w9WgXcQ?si=zzz');
  await page.getByLabel('Duración en minutos').fill('18');
  await page.getByRole('button', { name: 'Añadir vídeo' }).click();
  await expect(page.getByText('Cuello suelto')).toBeVisible();
  expect(bd.escritos.videos).toHaveLength(1);
  expect(bd.escritos.videos[0]).toMatchObject({ youtube_id: 'dQw4w9WgXcQ', duracion_minutos: 18, coleccion_id: 'c-1' });
  expect(JSON.stringify(bd.escritos.videos[0])).not.toContain('si=zzz');

  await page.screenshot({ path: '/private/tmp/claude-501/s/859172836134/scratchpad/clases-online-editor-nuevo.png' });
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.locator('#od-pub-c-1')).toHaveText('Borrador');
  await page.getByRole('switch', { name: 'Borrador' }).click();
  await expect(page.getByText('Publicada: ya la ven tus alumnas')).toBeVisible();
  expect(bd.escritos.parches).toContainEqual({ publicada: true });
  await expect(page.getByRole('switch', { name: 'Publicada' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Publicada' })).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/private/tmp/claude-501/s/859172836134/scratchpad/clases-online-lista-nuevo.png' });
});

test('si el servidor dice que no, no se anuncia éxito (con contador de intentos)', async ({ page }) => {
  await montar(page);
  // El panel nuevo es el que ven los estudios: se enciende como en producción.
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }),
  }));
  const bd = await baseDeDatos(page);
  bd.rechazar.activo = true;
  await ir(page, 'ondemand');
  await expect(page.getByRole('heading', { name: 'Clases online', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Nueva colección' }).click();
  await page.getByLabel('Nombre').fill('Rechazada');
  await page.getByRole('button', { name: 'Crear y añadir vídeos' }).click();
  await expect(page.getByText('No se ha guardado. Prueba otra vez; si sigue, avisa a soporte.')).toBeVisible();
  expect(bd.escritos.colecciones.length).toBeGreaterThan(0);
  await expect(page.getByText('Guardado', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Añadir un vídeo')).toHaveCount(0);
});
