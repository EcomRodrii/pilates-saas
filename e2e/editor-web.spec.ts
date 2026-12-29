import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado.ts';
import { resolveBloquesPantalla } from '../lib/portal-home-bloques.ts';

// El editor de la página de reservas: secciones a la izquierda, la página real
// en el centro y «Guardar», que publica solo lo que ha cambiado.

const BLOQUES = resolveBloquesPantalla(null, 'reservar').publicado;
// Cargan el panel y, dentro, la página: con la máquina cargada no caben en 30 s.
test.setTimeout(90_000);

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function preparar(page: Page) {
  const peticiones: { url: string; metodo: string; cuerpo: unknown }[] = [];
  await montar(page);
  await page.route('**/api/estudio/interruptores**', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, editorWeb: true })));
  await page.route('**/api/theme**', (r) => {
    const req = r.request();
    if (req.method() !== 'GET') peticiones.push({ url: new URL(req.url()).pathname, metodo: req.method(), cuerpo: req.postDataJSON() });
    return r.fulfill(json({ primary: '#2C352C', secondary: '#6B7A64', reservarTitular: 'Reserva tu clase' }));
  });
  await page.route('**/api/portal-bloques**', (r) => {
    const req = r.request();
    if (req.method() !== 'GET') peticiones.push({ url: new URL(req.url()).pathname, metodo: req.method(), cuerpo: req.postDataJSON() });
    return r.fulfill(json(BLOQUES));
  });
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json({
    studio: { id: 'studio-test', nombre: 'Estudio Alma', slug: 'tentare', ciudad: 'Marbella', descripcion: 'Estudio pequeño.', colorPrimario: '#2C352C' },
    tiposClase: [], salas: [], instructores: [], spots: [], planesTarifa: [], sesiones: [], videosOnDemand: [],
    rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [], challengeDefinitions: [],
    citasServicios: [], citasDisponibilidad: [], aforoReservas: [], socia: null,
    bloquesReservar: BLOQUES, reservarTitular: 'Reserva tu clase',
  })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  return peticiones;
}

test('lo que se edita se ve en la vista previa y «Guardar» publica solo eso', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const peticiones = await preparar(page);
  await ir(page, 'configuracion/editor-web');

  const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
  await expect(editor).toBeVisible({ timeout: 30_000 });
  const vista = page.frameLocator('iframe[title="Vista previa de la página de reservas"]');
  await expect(vista.locator('h1')).toHaveText('Reserva tu clase', { timeout: 30_000 });
  const guardar = editor.getByRole('button', { name: 'Guardar' });
  await expect(guardar).toBeDisabled();

  await editor.getByRole('button', { name: 'Portada', exact: true }).click();
  await expect(editor.getByRole('button', { name: /(Subir|Cambiar) portada/ })).toBeVisible();
  await editor.getByLabel('Titular').fill('Tu primera clase');
  await expect(vista.locator('h1')).toHaveText('Tu primera clase');
  await page.screenshot({ path: 'test-results/editor-web-ajustes.png' });

  await editor.getByRole('button', { name: 'Deshacer' }).click();
  await expect(vista.locator('h1')).toHaveText('Reserva tu clase');
  await editor.getByRole('button', { name: 'Rehacer' }).click();

  await editor.getByRole('button', { name: 'Agregar sección' }).click();
  await editor.getByRole('button', { name: 'Con título' }).click();
  await editor.getByLabel('Título (opcional)').fill('Sobre las clases');
  await expect(vista.getByText('Sobre las clases')).toBeVisible();
  await page.screenshot({ path: 'test-results/editor-web-seccion.png' });

  await editor.getByRole('button', { name: 'Ver como móvil' }).click();
  await page.screenshot({ path: 'test-results/editor-web-movil.png' });

  await guardar.click();
  await expect(editor.getByText('Guardado. Tus clientas ya lo ven.')).toBeVisible();
  expect(peticiones.map((p) => `${p.metodo} ${p.url}`)).toEqual([
    'POST /api/theme/publish', 'PUT /api/portal-bloques', 'POST /api/portal-bloques/publish',
  ]);
  expect(peticiones[0]!.cuerpo).toEqual({ campos: { reservarTitular: 'Tu primera clase' }, conoceBotonContraste: true });
});

test('un clic en la vista previa selecciona la sección', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await ir(page, 'configuracion/editor-web');
  const vista = page.frameLocator('iframe[title="Vista previa de la página de reservas"]');
  await vista.locator('h1').click({ timeout: 30_000 });
  await expect(page.getByRole('complementary', { name: 'Ajustes de Portada' })).toBeVisible();
});

test('sin el interruptor no hay editor', async ({ page }) => {
  await montar(page);
  await ir(page, 'configuracion/editor-web');
  await expect(page.getByRole('combobox', { name: 'Página que editas' })).toHaveValue('app', { timeout: 30_000 });
  await expect(page.getByRole('option', { name: 'Página de reservas' })).toBeDisabled();
});

test('el selector de página lleva a los widgets y a la app, y la app publica solo lo cambiado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const peticiones = await preparar(page);
  await ir(page, 'configuracion/editor-web');
  const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
  const selector = editor.getByRole('combobox', { name: 'Página que editas' });

  await selector.selectOption('widgets');
  await expect(editor.locator('#widgets')).toBeVisible();
  await editor.getByRole('radiogroup', { name: 'Con qué está hecha tu web' }).getByRole('radio', { name: /WordPress/ }).click();
  await editor.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(editor.getByText('Cargando el estilo de tus widgets…')).toBeHidden();
  await expect(page.frameLocator('iframe[title^="Vista previa:"]').getByText('Sin clases este día')).toBeVisible({ timeout: 45_000 });
  await expect(editor.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
  await page.screenshot({ path: 'test-results/editor-web-widgets.png' });

  await selector.selectOption('app');
  await editor.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: 'Colores', exact: true }).click();
  await editor.getByRole('radio', { name: 'Tal cual' }).click();
  await page.waitForTimeout(4_000);
  await page.screenshot({ path: 'test-results/editor-web-app.png' });
  await editor.getByRole('button', { name: 'Deshacer' }).click();
  await expect(editor.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
  expect(peticiones).toEqual([]);
});

test('el código de los widgets se copia sin salir del editor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await ir(page, 'configuracion/editor-web?pagina=widgets');
  const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
  await editor.getByRole('radiogroup', { name: 'Con qué está hecha tu web' }).getByRole('radio', { name: /WordPress/ }).click();
  await editor.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await editor.getByRole('navigation', { name: 'Pasos' }).or(editor.getByRole('list', { name: 'Pasos' })).getByRole('button', { name: 'Ponlo en tu web', exact: true }).click();
  await expect(editor.getByRole('button', { name: /Copiar/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/editor-web-codigo.png' });
});

test('Preferencias guarda el título para buscadores, y solo al pulsar Guardar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const peticiones = await preparar(page);
  await ir(page, 'configuracion/preferencias-web');
  const pantalla = page.getByTestId('preferencias-web');
  const seo = pantalla.getByRole('region', { name: 'Imagen de redes sociales y SEO' });
  const titulo = seo.getByRole('textbox', { name: /Título de la página de inicio/ });
  await expect(titulo).toBeVisible({ timeout: 30_000 });
  await expect(seo.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await titulo.fill('Pilates en Marbella');
  expect(peticiones).toEqual([]);
  await page.screenshot({ path: 'test-results/preferencias-web.png', fullPage: true });
  await seo.getByRole('button', { name: 'Guardar' }).click();
  await expect(pantalla.getByText('Guardado.')).toBeVisible();
  expect(peticiones[0]!.cuerpo).toEqual({ campos: { seoTitulo: 'Pilates en Marbella' }, conoceBotonContraste: true });
});

test('«atrás» del navegador pregunta si hay cambios sin guardar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await ir(page, 'configuracion/editor-web');
  const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
  await editor.getByRole('button', { name: 'Portada', exact: true }).click({ timeout: 30_000 });
  await editor.getByLabel('Titular').fill('Otro titular');

  const preguntas: string[] = [];
  page.on('dialog', (d) => { preguntas.push(d.message()); void d.dismiss(); });
  await page.evaluate(() => window.history.back());
  await expect.poll(() => preguntas.length).toBe(1);
  await expect(editor.getByLabel('Titular')).toHaveValue('Otro titular');
});

test('cada sección fija enseña lo suyo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await ir(page, 'configuracion/editor-web');
  const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
  const panel = (nombre: string) => editor.getByRole('complementary', { name: `Ajustes de ${nombre}` });

  await expect(page.frameLocator('iframe[title="Vista previa de la página de reservas"]').locator('h1')).toHaveText('Reserva tu clase', { timeout: 45_000 });
  await editor.getByRole('button', { name: 'Horario y reservas', exact: true }).click();
  await expect(panel('Horario y reservas').getByText('Fotos de actividad grandes')).toBeVisible();
  await page.screenshot({ path: 'test-results/editor-web-horario.png' });
  await editor.getByRole('button', { name: 'Bonos y membresías', exact: true }).click();
  await expect(panel('Bonos y membresías').getByRole('link', { name: 'Editar bonos y precios' })).toHaveAttribute('href', '/productos');
  await editor.getByRole('button', { name: 'Contacto y pie', exact: true }).click();
  await expect(panel('Contacto y pie').getByLabel('Instagram')).toBeVisible();
  await editor.getByRole('button', { name: 'Portada', exact: true }).click();
  await expect(panel('Portada').getByLabel('Titular')).toBeVisible();
  await page.screenshot({ path: 'test-results/editor-web-portada.png' });
});

test('con el editor encendido, «Editar app» abre este mismo editor', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await montar(page);
  await page.route('**/api/estudio/interruptores**', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true, editorWeb: true })));
  await ir(page, 'configuracion?tab=marca');
  await expect(page.getByRole('link', { name: 'Editar app' })).toHaveAttribute('href', '/configuracion/editor-web?pagina=app&volver=app', { timeout: 90_000 });
});
