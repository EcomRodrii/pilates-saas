import { test, expect } from '@playwright/test';
import { bundleEditorReal, cssEditorReal } from './editor-real-aislado';
let bundle: string;
let css: string;
test.beforeAll(async () => { bundle = await bundleEditorReal(); css = await cssEditorReal(); });
test.beforeEach(async ({ page }) => {
  await page.route('http://editor.local/**', r => r.fulfill({ contentType: 'text/html', body: new URL(r.request().url()).pathname.startsWith('/portal/') || new URL(r.request().url()).pathname.startsWith('/reservar/')
    ? '<div class="student-app">Vista propia del estudio</div>'
    : '<style>'+css+'</style><div class="panel-app"><div id="root"></div></div><script>'+bundle+'</script>' }));
});

for (const width of [375, 1440]) test(`cabecera y teclado del editor real a ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 681 });
  await page.goto('http://editor.local/configuracion/editor-web?pagina=reservas&volver=web');
  const editor = page.getByTestId('editor-web');
  await page.getByLabel('Página que editas').selectOption('app');
  await page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: 'Colores', exact: true }).click();
  await expect(page.getByLabel('Color de tu marca', { exact: true })).toBeVisible();
  await page.getByLabel('Página que editas').selectOption('widgets');
  await expect(editor.getByRole('button', { name: 'Elegir Luz' })).toBeVisible();
  const header = editor.locator('header');
  const h = await header.boundingBox();
  expect(h!.x).toBeGreaterThanOrEqual(0);
  expect(h!.x + h!.width).toBeLessThanOrEqual(width);
  for (const control of [header.getByRole('link', { name: 'Ver la página' }), header.getByRole('button', { name: 'Guardar', exact: true })]) {
    const b = await control.boundingBox();
    expect(b!.x).toBeGreaterThanOrEqual(h!.x);
    expect(b!.x + b!.width).toBeLessThanOrEqual(h!.x + h!.width);
    expect(b!.y + b!.height).toBeLessThanOrEqual(h!.y + h!.height);
  }
  await page.getByLabel('Página que editas').focus();
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[inert], [aria-hidden="true"]'))).toBe(false);
  }
  await expect(page.getByLabel('Color de tu marca', { exact: true })).toBeHidden();
  expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => (window as any).__envios)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
});
for (const marca of ['rosa', 'verde']) test(`guardar Widgets y Reservas (${marca}) conserva el resto del tema y sus borradores`, async ({ page }) => {
  await page.goto(`http://editor.local/configuracion/editor-web?pagina=reservas&volver=web&marca=${marca}`);
  const editor = page.getByTestId('editor-web');
  await editor.getByRole('button', { name: 'Portada', exact: true }).click();
  await page.getByLabel('Titular', { exact: true }).fill('Mi horario nuevo');
  await page.getByLabel('Página que editas').selectOption('widgets');
  await editor.getByRole('button', { name: 'Elegir Luz' }).click();
  await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
  await editor.getByRole('button', { name: 'Confirmar estilo en mi web' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__estilos.length)).toBe(1);
  await page.getByLabel('Página que editas').selectOption('reservas');
  await expect(page.getByLabel('Titular', { exact: true })).toHaveValue('Mi horario nuevo');
  await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
  const tema = await page.evaluate(() => ({ tema: (window as any).__tema, envios: (window as any).__envios, estilos: (window as any).__estilos }));
  expect(tema.envios).toEqual([{ reservarTitular: 'Mi horario nuevo' }]);
  expect(tema.estilos).toHaveLength(1);
  expect(tema.estilos[0].motivo).toBe('aplicar');
  expect(tema.tema.widgetWeb.estilo).toBe('luz');
  expect(tema.tema.primary).toBe(marca === 'verde' ? '#245C42' : '#FF0048');
  expect(tema.tema.appAlumna.tipografia).toBe(marca === 'verde' ? 'editorial' : 'geometrica');
  expect(tema.tema.logoUrl).toBe('/logo-del-estudio.svg');
  expect(tema.tema.faviconUrl).toBe('/favicon-del-estudio.png');
  await expect(page.getByTestId('editor-web')).toHaveCount(1);
});
