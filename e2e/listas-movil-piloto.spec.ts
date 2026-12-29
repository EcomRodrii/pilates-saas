import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// Dinero en el teléfono (piloto): Cobros, Facturas, Membresías, Clientes con plan y Tarjeta regalo. Los demás estudios, como
// estaban (la foto del «antes»). Mismas funciones; mirar y filtrar no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

async function abrir(page: Page, studioId: string, ruta: string, rol = 'PROPIETARIO') {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: true }) }));
  const escrituras: string[] = [];
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  page.on('request', (r) => {
    const ruta = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && (/^\/rest\/v1\/(?!rpc\/)/.test(ruta) || /^\/api\/(recibos|cobros|stripe|suscripciones|membresias|planes|productos|pos|facturas|ingresos-manuales|estudio|gestion)(\/|$)/.test(ruta))) escrituras.push(`${r.method()} ${ruta}`);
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

test('cobros: cuatro cifras, filtros y cobrar a varias, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'cobros?tab=deudas');
  await expect(page.locator('[data-panel-movil]')).toBeAttached({ timeout: 60_000 });
  // Las mismas cifras que en el ordenador.
  for (const n of ['Cobrado este mes', 'Te deben', 'Devueltos y fallidos', 'Próximos 7 días']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await expect(page.locator('[data-deudora]').first()).toBeVisible();
  await fotos(page, 'f2-despues-cobros');

  await page.getByRole('button', { name: 'Seleccionar varias' }).tap();
  await page.getByRole('button', { name: /^Marcar a /, disabled: false }).first().tap();
  await page.getByRole('button', { name: 'Marcar 1 como cobrado' }).tap();
  const metodos = page.getByRole('menu', { name: 'Marcar 1 como cobrado' });
  for (const n of ['Efectivo', 'Tarjeta', 'Bizum', 'Transferencia']) await expect(metodos.getByRole('menuitem', { name: n })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f2-despues-cobros-varias-320.png`);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Dejar de seleccionar' }).tap();

  await page.getByRole('button', { name: /^Abrir la ficha de / }).first().tap();
  await expect(page.getByTestId('ficha-deudora')).toBeVisible();
  await retratar(page, `${CAPTURAS}/f2-despues-cobros-ficha-320.png`);
  await page.getByRole('button', { name: 'Cerrar la ficha' }).tap();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Nuevo cobro' }).first().tap();
  const nuevo = page.getByTestId('dialogo-nuevo-cobro');
  await expect(nuevo).toBeVisible();
  await expect.poll(async () => { const c = (await nuevo.boundingBox())!; return Math.round(c.y + c.height); }).toBe(844);
  await retratar(page, `${CAPTURAS}/f2-despues-nuevo-cobro-390.png`);
  expect(escrituras).toEqual([]);
});

test('el resto de Dinero: cada vista entera, a 390 y 320', async ({ page }) => {
  test.setTimeout(240_000);
  const escrituras = await abrir(page, 'studio-1', 'cobros?tab=cobrado');
  await expect(page.getByTestId('cobrado-neto')).toBeVisible({ timeout: 60_000 });
  for (const n of ['Descargar para la gestoría', 'Periodo anterior']) await expect(page.getByRole('button', { name: n })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Caja' }).first()).toBeVisible();
  await fotos(page, 'f2-despues-cobrado');

  await ir(page, 'cobros?tab=mes');
  await expect(page.getByRole('region', { name: 'Cuotas mes a mes' })).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-mes-a-mes');

  await ir(page, 'productos?tab=planes');
  for (const n of ['Cuotas activas', 'Bonos vendidos', 'A la venta']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-membresias');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Crear tarifa' }).first().tap();
  await expect(page.locator('[data-pantalla-formulario]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Volver a / })).toBeVisible();
  await fotos(page, 'f2-despues-crear-tarifa');

  await ir(page, 'productos?tab=regalo');
  await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-regalo');
  expect(escrituras).toEqual([]);
});

test('facturas: tocar la fila, PDF y exportar, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'facturas');
  const fila = page.getByTestId('fila-factura-movil').first();
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-facturas');
  for (const nombre of [/^Ver la factura/, /^PDF de la factura/]) expect((await fila.getByRole('button', { name: nombre }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await fila.getByRole('button', { name: /^Ver la factura/ }).tap();
  await expect(page.getByRole('button', { name: 'Descargar PDF' })).toBeInViewport();
  await page.getByRole('button', { name: 'Descargar PDF' }).click({ trial: true });
  await retratar(page, `${CAPTURAS}/f2-despues-factura-vista-320.png`);
  await page.getByRole('button', { name: 'Cerrar vista previa' }).tap();

  await page.getByRole('button', { name: 'Agrupar y exportar' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Agrupar y exportar' });
  await expect(hoja.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f2-despues-facturas-hoja-320.png`);
  await hoja.getByRole('radio', { name: 'Por cliente' }).tap();
  await expect(page.getByTestId('fila-factura-movil').first()).toBeVisible();
  expect(escrituras).toEqual([]);
});

test('clientes con plan: cifras, buscar, asignar y filtrar, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'productos?tab=contratadas');
  await expect(page.getByTestId('buscar-contratadas')).toBeVisible({ timeout: 60_000 });
  for (const n of ['En vigor', 'Requieren atención', 'En pausa', 'Renuevan en 7 días']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await fotos(page, 'f2-despues-contratadas');
  await expect(page.getByTestId('asignar-membresia')).toHaveCount(1);

  await page.getByTestId('filtro-atencion').tap();
  await expect(page.getByTestId('filtro-atencion')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Filtrar por tipo' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Tipo de membresía' });
  await retratar(page, `${CAPTURAS}/f2-despues-contratadas-tipo-320.png`);
  await hoja.getByRole('radio', { name: 'Bonos' }).tap();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('button', { name: /^Filtrar por tipo \(Bono/ })).toBeVisible();
  expect(escrituras).toEqual([]);
});

for (const [nombre, ruta, marca] of [['facturas', 'facturas', 'facturado-mes'], ['contratadas', 'productos?tab=contratadas', 'membresias-contratadas']] as const) {
  test(`otro estudio: ${nombre} como estaba (el «antes»)`, async ({ page }) => {
    await abrir(page, STUDIO_ID, ruta);
    await expect(page.getByTestId(marca)).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-panel-movil], .pm-redondo')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Agrupar y exportar' })).toHaveCount(0);
    await fotos(page, `f2-antes-${nombre}`);
  });
}

// La disposición no reparte permisos: recepción asigna, manager no ve lo que ya no veía.
test('por rol: recepción asigna desde su lista', async ({ page }) => {
  await abrir(page, 'studio-1', 'productos?tab=contratadas', 'RECEPCION');
  await expect(page.getByTestId('asignar-membresia')).toBeVisible({ timeout: 60_000 });
});

test('por rol: el manager sigue sin la lista ni asignar', async ({ page }) => {
  await abrir(page, 'studio-1', 'productos?tab=contratadas', 'MANAGER');
  // Sin permiso de dinero esa vista no existe para el manager: la dirección le deja en el catálogo.
  await expect(page.getByRole('heading', { level: 1, name: 'Membresías' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('membresias-contratadas')).toHaveCount(0);
  await expect(page.getByTestId('asignar-membresia')).toHaveCount(0);
});
