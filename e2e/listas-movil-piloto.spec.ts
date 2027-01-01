import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, RECIBOS, SOCIOS, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// Dinero en el teléfono (piloto): Cobros, Facturas, Membresías, Clientes con plan y Tarjeta regalo. Los demás estudios, como
// estaban (la foto del «antes»). Mismas funciones; mirar y filtrar no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

async function abrir(page: Page, studioId: string, ruta: string, rol = 'PROPIETARIO', tablas: Record<string, unknown[]> = {}) {
  await montar(page);
  for (const [tabla, filas] of Object.entries(tablas)) await page.route(`**/rest/v1/${tabla}**`, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(filas) }));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: true, panelMovil: true }) }));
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
  for (const n of [/^Cobrado en /, /^Te deben/, /^Devueltos y fallidos/, /^Próximos 7 días/]) await expect(page.getByRole('button', { name: n }).first()).toBeVisible();
  await expect(page.locator('[data-deudora]').first()).toBeVisible();
  await fotos(page, 'f2-despues-cobros');

  await page.getByRole('button', { name: 'Seleccionar varias' }).tap();
  await page.locator('[data-deudora]:enabled').first().tap();
  await page.getByRole('button', { name: 'Marcar 1 como cobrado' }).tap();
  const metodos = page.getByRole('menu', { name: '¿Cómo te han pagado?' });
  for (const n of ['Efectivo', 'Tarjeta', 'Bizum', 'Transferencia']) await expect(metodos.getByRole('menuitem', { name: n })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f2-despues-cobros-varias-320.png`);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Dejar de seleccionar' }).tap();

  await expect(metodos).toHaveCount(0);
  await page.locator('[data-deudora]').first().tap();
  await expect(page.getByTestId('ficha-deudora')).toBeVisible();
  await retratar(page, `${CAPTURAS}/f2-despues-cobros-ficha-320.png`);
  await page.getByRole('dialog', { name: /^Ficha de / }).getByRole('button', { name: 'Cerrar' }).tap();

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
  await page.getByRole('button', { name: 'Más acciones de Cobros' }).tap();
  await expect(page.getByRole('menuitem', { name: 'Abrir la caja' })).toBeVisible();
  await page.keyboard.press('Escape');
  const resumen = page.getByRole('region', { name: 'Resumen de lo cobrado' });
  await expect(resumen.getByRole('button', { name: 'Descargar para la gestoría' })).toBeVisible();
  // Todas las formas de pago siguen dichas, también las que no tienen ningún cobro.
  for (const n of ['Domiciliación', 'Bizum', 'Transferencia']) await expect(page.getByRole('region', { name: 'Cómo te han pagado' })).toContainText(n);
  for (const n of ['Hoy', 'Semana', 'Mes']) await expect(page.getByRole('radiogroup', { name: 'Periodo' }).getByRole('radio', { name: n })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Buscar cliente o concepto' })).toBeVisible();
  await fotos(page, 'f2-despues-cobrado');

  await ir(page, 'cobros?tab=mes');
  await expect(page.getByRole('region', { name: 'Cuotas mes a mes' })).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-mes-a-mes');
  await page.getByRole('radiogroup', { name: 'Filtrar' }).getByRole('radio', { name: /^Sin pagar/ }).tap();
  await page.getByRole('button', { name: /^Mes: / }).tap();
  await expect(page.getByRole('dialog', { name: 'Mes' })).toBeVisible();
  await page.keyboard.press('Escape');

  await ir(page, 'productos?tab=planes');
  for (const n of ['Cuotas activas', 'Bonos vendidos', 'A la venta']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-membresias');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /^Crear tarifa/ }).first().tap();
  await expect(page.locator('[data-pantalla-formulario]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Volver a / })).toBeVisible();
  await fotos(page, 'f2-despues-crear-tarifa');

  await ir(page, 'productos?tab=regalo');
  await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-regalo');
  expect(escrituras).toEqual([]);
});

test('mes a mes a 320: la cifra y «Marcar pagado» enteros, con un importe grande y un nombre largo', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  // La pantalla solo enseña el mes en curso en Madrid: con el vencimiento sembrado (hace 4 días), del 1 al 4 caía en el anterior.
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  await abrir(page, 'studio-1', 'cobros?tab=mes', 'PROPIETARIO', {
    socios: SOCIOS.map((s) => (s.id === 'soc-2' ? { ...s, nombre: 'María de los Ángeles', apellidos: 'Fernández-Villaverde Echevarría' } : s)),
    recibos: RECIBOS.map((r) => (r.id === 'rec-2' ? { ...r, importe: 12345.67, fecha_vencimiento: hoy } : r)),
  });
  const seccion = page.getByRole('region', { name: 'Cuotas mes a mes' });
  const importe = seccion.locator('.mv-cuota-importe').filter({ hasText: '12.345,67' });
  await expect(importe).toBeVisible({ timeout: 60_000 });
  const boton = seccion.getByRole('button', { name: /^Marcar pagado a María/ });
  await expect(boton).toBeVisible();
  // Ni la cifra, ni el nombre, ni el botón se salen de su sitio, se parten o quedan recortados.
  const fila = seccion.locator('.mv-cuota').filter({ has: page.locator('.mv-cuota-importe').filter({ hasText: '12.345,67' }) });
  await expect(fila).toHaveCount(1);
  const medidas = await fila.evaluate((fila) => {
    const caja = (e: Element) => e.getBoundingClientRect();
    const cifra = fila.querySelector('.mv-cuota-importe')!;
    const texto = fila.querySelector<HTMLElement>('.mv-texto')!;
    const nombre = texto.querySelector<HTMLElement>(':scope > b')!;
    const boton = fila.querySelector<HTMLElement>('button')!;
    const c = caja(cifra), t = caja(texto), b = caja(boton), f = caja(fila);
    return {
      lineasCifra: cifra.getClientRects().length,
      cifraDentro: c.left >= t.left - 0.5 && c.right <= t.right + 0.5,
      nombreEntero: nombre.scrollWidth <= nombre.clientWidth,
      botonEntero: boton.scrollWidth <= boton.clientWidth && b.right <= f.right + 0.5,
      sinPisarse: b.left >= t.right - 0.5 || b.top >= t.bottom - 0.5,
    };
  });
  expect(medidas).toEqual({ lineasCifra: 1, cifraDentro: true, nombreEntero: true, botonEntero: true, sinPisarse: true });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await retratar(page, `${CAPTURAS}/f2-mes-a-mes-largo-320.png`);
});

test('sin cobros ni cuotas, a 320: las dos vistas lo dicen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await abrir(page, 'studio-1', 'cobros?tab=mes', 'PROPIETARIO', { recibos: [], suscripciones: [] });
  await expect(page.getByText('Ninguna cuota mensual en este mes.')).toBeVisible({ timeout: 60_000 });
  await retratar(page, `${CAPTURAS}/f2-mes-a-mes-vacio-320.png`);
  await ir(page, 'cobros?tab=cobrado');
  await expect(page.getByText('No hay cobros en este periodo.')).toBeVisible({ timeout: 60_000 });
  await retratar(page, `${CAPTURAS}/f2-cobrado-vacio-320.png`);
});

test('facturas: tocar la fila, PDF y exportar, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1', 'facturas');
  const fila = page.getByTestId('fila-factura-movil').first();
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f2-despues-facturas');
  expect((await fila.getByRole('button', { name: /^Ver la factura/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await fila.getByRole('button', { name: /^Ver la factura/ }).tap();
  await expect(page.getByRole('button', { name: 'Descargar PDF' })).toBeInViewport();
  await page.getByRole('button', { name: 'Descargar PDF' }).click({ trial: true });
  await retratar(page, `${CAPTURAS}/f2-despues-factura-vista-320.png`);
  await page.getByRole('dialog', { name: /^Factura / }).getByRole('button', { name: 'Cerrar' }).tap();

  await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();
  await page.getByRole('radiogroup', { name: 'Agrupar' }).getByRole('radio', { name: 'Por cliente' }).tap();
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
  await expect(page.getByTestId('filtro-atencion')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Filtrar', exact: true }).tap();
  const hoja = page.getByRole('dialog', { name: 'Tipo de membresía' });
  await retratar(page, `${CAPTURAS}/f2-despues-contratadas-tipo-320.png`);
  await hoja.getByRole('radio', { name: 'Bonos' }).tap();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('button', { name: /^Filtrar \(1/ })).toBeVisible();
  expect(escrituras).toEqual([]);
});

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

for (const [nombre, ruta, rol] of [['facturas', 'facturas', 'PROPIETARIO'], ['contratadas', 'productos?tab=contratadas', 'RECEPCION']]) {
  test(`otro estudio (${rol}): ${nombre} con el panel nuevo, sin escribir nada`, async ({ page }) => {
    const escrituras = await abrir(page, STUDIO_ID, ruta, rol);
    await expect(page.locator('.panel-app[data-panel-movil]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('main h1').first()).toBeVisible();
    expect(escrituras).toEqual([]);
  });
}

// Los permisos no cambian al abrirlo: el manager sigue sin la lista ni asignar, en cualquier estudio.
test('otro estudio: el manager sigue sin la lista ni asignar', async ({ page }) => {
  await abrir(page, STUDIO_ID, 'productos?tab=contratadas', 'MANAGER');
  await expect(page.getByRole('heading', { level: 1, name: 'Membresías' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('membresias-contratadas')).toHaveCount(0);
  await expect(page.getByTestId('asignar-membresia')).toHaveCount(0);
});

test.describe('en el ordenador las dos vistas siguen como estaban', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' });
  test('lo cobrado y mes a mes, sin la forma del teléfono', async ({ page }) => {
    const escrituras = await abrir(page, 'studio-1', 'cobros?tab=cobrado');
    await expect(page.getByTestId('cobrado-neto')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('region', { name: 'Resumen de lo cobrado' })).toHaveCount(0);
    for (const n of ['Descargar para la gestoría', 'Periodo anterior']) await expect(page.getByRole('button', { name: n })).toBeVisible();
    await retratar(page, `${CAPTURAS}/f2-escritorio-cobrado-1440.png`);
    await ir(page, 'cobros?tab=mes');
    await expect(page.getByRole('region', { name: 'Cuotas mes a mes' }).getByRole('checkbox', { name: 'Solo sin pagar' })).toBeVisible({ timeout: 60_000 });
    await retratar(page, `${CAPTURAS}/f2-escritorio-mes-a-mes-1440.png`);
    expect(escrituras).toEqual([]);
  });
});
