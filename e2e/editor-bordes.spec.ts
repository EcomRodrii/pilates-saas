import { test, expect, type Page } from '@playwright/test';
import { bundleEditorReal } from './editor-real-aislado';

/** El editor de la app enseña una sección a la vez: se elige en el árbol de la izquierda. */
const seccion = (page: import('@playwright/test').Page, nombre: string) =>
  page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: nombre, exact: true }).click();
let bundle: string;
test.beforeAll(async () => { bundle = await bundleEditorReal(); });
test.beforeEach(async ({ page }) => {
  await page.route('http://editor.local/**', r => r.fulfill({ contentType: 'text/html', body:
    new URL(r.request().url()).pathname.startsWith('/portal/') || new URL(r.request().url()).pathname.startsWith('/reservar/')
      ? '<div class="student-app">Contenido sintético</div>'
      : '<div class="panel-app"><div id="root"></div></div><script>'+bundle+'</script>' }));
});
const guardar = (page: Page) => page.getByTestId('editor-web').getByRole('button', { name: 'Guardar', exact: true });
const cambiar = (page: Page, modo: string) => page.getByLabel('Página que editas').selectOption(modo);
const pendiente = (page: Page, modo: string) => page.locator(`[data-modo-editor="${modo}"]`);
async function confirmarWidgets(page: Page) {
  await guardar(page).click();
  await page.getByRole('button', { name: 'Confirmar estilo en mi web' }).click();
}

test('rechazo mantiene pendiente App; descarte limpia solo su borrador y no publica', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app');
  await expect(guardar(page)).toBeDisabled();
  await seccion(page, 'Colores');
  await page.getByLabel('Color de tu marca en hexadecimal', { exact: true }).fill('#A35774');
  await expect(guardar(page)).toBeEnabled();
  await page.evaluate(() => { (window as any).__rechazarTema = true; });
  await guardar(page).click();
  await expect(page.getByRole('alert')).toHaveText('Cambio rechazado por el servidor.');
  await expect(pendiente(page, 'app')).toHaveAttribute('data-cambios-pendientes', 'true');
  await cambiar(page, 'widgets');
  await expect(guardar(page)).toBeDisabled();
  await cambiar(page, 'app');
  await expect(guardar(page)).toBeEnabled();
  await seccion(page, 'Colores');
  await expect(page.getByLabel('Color de tu marca en hexadecimal', { exact: true })).toHaveValue('#A35774');
  await page.getByRole('button', { name: 'Descartar apariencia' }).click();
  await expect(guardar(page)).toBeDisabled();
  await expect(pendiente(page, 'app')).toHaveAttribute('data-cambios-pendientes', 'false');
  expect(await page.evaluate(() => (window as any).__envios)).toEqual([{ primary: '#A35774' }]);
  expect(await page.evaluate(() => (window as any).__tema.primary)).toBe('#FF0048');
});

test('publicar App actualiza base heredada de Widgets sin perder dos borradores', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets&volver=web');
  await expect(page.getByLabel('Base de widgets')).toContainText('#FF0048');
  await page.getByRole('button', { name: 'Elegir Luz' }).click();
  await cambiar(page, 'reservas');
  await page.getByRole('button', { name: 'Portada', exact: true }).click();
  await page.getByLabel('Titular', { exact: true }).fill('Reservas todavía en borrador');
  await cambiar(page, 'app');
  await seccion(page, 'Colores');
  await page.getByLabel('Color de tu marca en hexadecimal', { exact: true }).fill('#2B6550');
  await seccion(page, 'Tipografía');
  await page.getByRole('radio', { name: /Editorial/ }).click();
  await guardar(page).click();
  await expect(guardar(page)).toBeDisabled();
  await expect(pendiente(page, 'app')).toHaveAttribute('data-cambios-pendientes', 'false');
  await cambiar(page, 'widgets');
  await expect(page.getByLabel('Base de widgets')).toHaveText('#2B6550 · editorial');
  await expect(page.getByLabel('Estilo de widgets en borrador')).toHaveText('luz');
  await expect(page.getByLabel('Estilo de widgets publicado')).toHaveText('bosque');
  await expect(guardar(page)).toBeEnabled();
  await confirmarWidgets(page);
  await expect(guardar(page)).toBeDisabled();
  await cambiar(page, 'reservas');
  await expect(page.getByLabel('Titular', { exact: true })).toHaveValue('Reservas todavía en borrador');
  await expect(guardar(page)).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__tema.reservarTitular)).toBe('Horario propio');
  page.once('dialog', d => d.dismiss());
  await page.getByRole('button', { name: 'Salir del editor' }).click();
  await expect(page).toHaveURL(/pagina=reservas/);
});

test('409 relee publicado, conserva borrador y reintenta contra la base nueva', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets');
  await expect(page.getByLabel('Estilo de widgets publicado')).toHaveText('bosque');
  await page.getByRole('button', { name: 'Elegir Luz' }).click();
  await page.evaluate(() => { (window as any).__tema.widgetWeb = { ...(window as any).__tema.widgetWeb, estilo: 'carbon' }; });
  await confirmarWidgets(page);
  await expect(page.getByRole('alert')).toHaveText('El estilo de tus widgets acaba de cambiar desde otra pestaña. Hemos vuelto a leer lo que hay en tu web: revísalo y vuelve a publicar.');
  await expect(page.getByLabel('Estilo de widgets publicado')).toHaveText('carbon');
  await expect(page.getByLabel('Estilo de widgets en borrador')).toHaveText('luz');
  await expect(guardar(page)).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__tema.widgetWeb.estilo)).toBe('carbon');
  await cambiar(page, 'app');
  await cambiar(page, 'widgets');
  await confirmarWidgets(page);
  await expect(guardar(page)).toBeDisabled();
  const estado = await page.evaluate(() => ({ pedidos: (window as any).__estilos, tema: (window as any).__tema }));
  expect(estado.pedidos.map((p: { esperado: { estilo: string } }) => p.esperado.estilo)).toEqual(['bosque', 'carbon']);
  expect(estado.tema.widgetWeb.estilo).toBe('luz');
  expect(estado.tema.primary).toBe('#FF0048');
});

test('retirar permiso con confirmación abierta bloquea publicación y modo Reservas', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets');
  await expect(page.getByLabel('Estilo de widgets publicado')).toHaveText('bosque');
  await page.getByRole('button', { name: 'Elegir Luz' }).click();
  await guardar(page).click();
  await expect(page.getByRole('button', { name: 'Confirmar estilo en mi web' })).toBeVisible();
  await page.evaluate(() => { (window as any).__rol = 'MANAGER'; dispatchEvent(new Event('estudio-cambiado')); });
  await expect(page.getByRole('button', { name: 'Confirmar estilo en mi web' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Elegir Luz' })).toBeDisabled();
  await expect(guardar(page)).toBeDisabled();
  await expect(page.getByRole('option', { name: 'Página de reservas' })).toBeDisabled();
  await cambiar(page, 'app');
  await expect(page.getByRole('radiogroup', { name: 'Estilo de la app' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__envios)).toEqual([]);
  await page.evaluate(() => { (window as any).__rol = 'INSTRUCTOR'; dispatchEvent(new Event('estudio-cambiado')); });
  await expect(page.getByTestId('editor-web')).toHaveCount(0);
  await expect(page.getByText('No tienes acceso a este editor.', { exact: false })).toBeVisible();
});

test('cambio de estudio remonta la entrada real sin filtrar ni publicar el borrador anterior', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app');
  await seccion(page, 'Colores');
  await page.getByLabel('Color de tu marca en hexadecimal', { exact: true }).fill('#ABCDEF');
  await expect(guardar(page)).toBeEnabled();
  await cambiar(page, 'widgets');
  await page.getByRole('button', { name: 'Elegir Luz' }).click();
  await cambiar(page, 'app');
  await page.evaluate(() => {
    (window as any).__estudio = { ...(window as any).__estudio, id: 'segundo', slug: 'segundo', nombre: 'Segundo estudio' };
    dispatchEvent(new Event('estudio-cambiado'));
  });
  await seccion(page, 'Colores');
  await expect(page.getByLabel('Color de tu marca en hexadecimal', { exact: true })).toHaveValue('#245C42');
  await expect(guardar(page)).toBeDisabled();
  await seccion(page, 'Tipografía');
  await expect(page.getByRole('radio', { name: /Editorial/ })).toHaveAttribute('aria-checked', 'true');
  await cambiar(page, 'widgets');
  await expect(page.getByLabel('Estilo de widgets en borrador')).toHaveText('bosque');
  await expect(guardar(page)).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__enviosPorEstudio)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__temas.sintetico.primary)).toBe('#FF0048');
});
