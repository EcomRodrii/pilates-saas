import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// Facturas y membresías contratadas en el teléfono (piloto): filas y filtros en una hoja. Los demás estudios, como
// estaban (la foto del «antes»). Mismas funciones; mirar y filtrar no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

async function abrir(page: Page, studioId: string, ruta: string, rol = 'PROPIETARIO') {
  await montar(page);
  const escrituras: string[] = [];
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/rest\/v1\/(facturas|suscripciones|recibos)/.test(r.url())) escrituras.push(`${r.method()} ${r.url()}`);
  });
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol } : e)))));
  await ir(page, ruta);
  return escrituras;
}

async function fotos(page: Page, nombre: string) {
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await retratar(page, `${CAPTURAS}/${nombre}-${ancho}.png`);
  }
}

test('facturas: fila, vista previa, PDF y exportar, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'facturas');
  const fila = page.getByTestId('fila-factura-movil').first();
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'despues-facturas');
  for (const nombre of ['Ver', 'PDF']) expect((await fila.getByRole('button', { name: nombre }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await fila.getByRole('button', { name: 'Ver' }).tap();
  await expect(page.getByRole('button', { name: 'Descargar PDF' })).toBeInViewport();
  await page.getByRole('button', { name: 'Descargar PDF' }).click({ trial: true });
  await retratar(page, `${CAPTURAS}/despues-factura-vista-320.png`);
  await page.getByRole('button', { name: 'Cerrar vista previa' }).tap();

  await page.getByRole('button', { name: 'Agrupar y exportar' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Agrupar y exportar' });
  await expect(hoja.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();
  await hoja.getByRole('button', { name: 'Por cliente' }).tap();
  await expect(page.getByTestId('fila-factura-movil').first()).toBeVisible();
  expect(escrituras).toEqual([]);
});

test('contratadas: buscar, asignar y filtrar desde una hoja, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'productos?tab=contratadas');
  await expect(page.getByTestId('resumen-contratadas')).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'despues-contratadas');
  await expect(page.getByTestId('asignar-membresia')).toHaveCount(1);
  await expect(page.getByTestId('buscar-contratadas')).toHaveCount(1);

  await page.getByRole('button', { name: 'Filtros' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Filtros' });
  await retratar(page, `${CAPTURAS}/despues-contratadas-filtros-320.png`);
  await hoja.getByTestId('filtro-atencion').tap();
  await expect(hoja).toBeHidden();
  expect(escrituras).toEqual([]);
});

for (const [nombre, ruta, marca] of [['facturas', 'facturas', 'facturado-mes'], ['contratadas', 'productos?tab=contratadas', 'membresias-contratadas']] as const) {
  test(`otro estudio: ${nombre} como estaba (el «antes»)`, async ({ page }) => {
    await abrir(page, STUDIO_ID, ruta);
    await expect(page.getByTestId(marca)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('resumen-contratadas')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Agrupar y exportar' })).toHaveCount(0);
    await fotos(page, `antes-${nombre}`);
  });
}

// La disposición no reparte permisos: recepción asigna, manager no ve lo que ya no veía.
test('por rol: recepción asigna desde su lista', async ({ page }) => {
  await abrir(page, 'studio-1', 'productos?tab=contratadas', 'RECEPCION');
  await expect(page.getByTestId('resumen-contratadas')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('asignar-membresia')).toBeVisible();
});

test('por rol: el manager sigue sin la lista ni asignar', async ({ page }) => {
  await abrir(page, 'studio-1', 'productos?tab=contratadas', 'MANAGER');
  // Sin permiso de dinero esa vista no existe para el manager: la dirección le deja en el catálogo.
  await expect(page.getByRole('heading', { level: 1, name: 'Membresías' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('membresias-contratadas')).toHaveCount(0);
  await expect(page.getByTestId('asignar-membresia')).toHaveCount(0);
});
