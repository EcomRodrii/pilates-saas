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

const encenderPanelNuevo = (page: Page) => page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }));

const INFORME = {
  totales: { minutos: 3482, reproducciones: 479, clientas: 64, meGusta: 88 },
  anterior: { minutos: 2950, reproducciones: 440, clientas: 58 },
  dias: Array.from({ length: 30 }, (_, i) => ({ dia: `2026-11-${String(i + 1).padStart(2, '0')}`, minutos: 40 + i * 5 + (i % 3) * 20 })),
  clientas: [
    { id: 'a', nombre: 'Clienta de ejemplo 1', minutos: 412, videos: 31, meGusta: 9, accede: 'Mensual ilimitada', ultimaVez: '2026-11-30' },
    { id: 'b', nombre: 'Clienta de ejemplo 2', minutos: 286, videos: 22, meGusta: 4, accede: null, ultimaVez: '2026-11-29' },
  ],
  videos: [{ id: 'v1', titulo: 'Cuello suelto', youtubeId: 'dQw4w9WgXcQ', minutos: 1604, reproducciones: 214, terminan: 71, meGusta: 38 }],
};

const abrirPanel = async (page: Page, ruta: string) => {
  await montar(page);
  await encenderPanelNuevo(page);
  const bd = await baseDeDatos(page);
  await page.route((u) => u.pathname === '/api/ondemand/informes', (r) => json(r, INFORME));
  await ir(page, ruta);
  return bd;
};

test('crear un programa, añadirle un vídeo y publicarlo; un enlace que no es de YouTube no se escribe', async ({ page }) => {
  const bd = await abrirPanel(page, 'ondemand?vista=programas');
  await page.getByRole('button', { name: 'Nuevo programa' }).click({ timeout: 30_000 });
  await page.getByLabel('Nombre').fill('Espalda sana');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: 'Añadir vídeo' })).toBeVisible();
  expect(bd.escritos.colecciones).toHaveLength(1);
  expect(bd.escritos.colecciones[0]).toMatchObject({ titulo: 'Espalda sana', acceso: 'CUOTA', tipo: 'PROGRAMA' });

  await page.getByRole('button', { name: 'Añadir vídeo' }).click();
  await page.getByLabel('Título').fill('Cuello suelto');
  await page.getByLabel('Enlace de YouTube').fill('https://example.com/video');
  await expect(page.getByText('Ese enlace no parece de YouTube.')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('alert').first()).toContainText('no parece de YouTube');
  expect(bd.escritos.videos).toHaveLength(0);

  await page.getByLabel('Enlace de YouTube').fill('https://youtu.be/dQw4w9WgXcQ?si=zzz');
  await page.getByLabel('Duración (min)').fill('18');
  await page.screenshot({ path: 'test-results/od-nuevo-video.png' });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Vídeo guardado')).toBeVisible();
  expect(bd.escritos.videos).toHaveLength(1);
  expect(bd.escritos.videos[0]).toMatchObject({ youtube_id: 'dQw4w9WgXcQ', duracion_minutos: 18, coleccion_id: 'c-1' });
  expect(JSON.stringify(bd.escritos.videos[0])).not.toContain('si=zzz');
});

test('si el servidor dice que no, no se anuncia éxito (con contador de intentos)', async ({ page }) => {
  const bd = await abrirPanel(page, 'ondemand?vista=programas');
  bd.rechazar.activo = true;
  await page.getByRole('button', { name: 'Nuevo programa' }).click({ timeout: 30_000 });
  await page.getByLabel('Nombre').fill('Rechazado');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('No se ha guardado. Prueba otra vez; si sigue, avisa a soporte.')).toBeVisible();
  expect(bd.escritos.colecciones.length).toBeGreaterThan(0);
  await expect(page.getByText('Guardado', { exact: true })).toHaveCount(0);
});

test('Informes On Demand enseña las cifras y quién ve más', async ({ page }) => {
  await abrirPanel(page, 'ondemand?vista=informes');
  await expect(page.getByRole('heading', { name: 'Informes On Demand', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('3482').or(page.getByText('3.482'))).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Clienta de ejemplo 1' })).toBeVisible();
  await expect(page.getByText('Sin plan activo')).toBeVisible();
  await page.screenshot({ path: 'test-results/od-informes.png' });
});
