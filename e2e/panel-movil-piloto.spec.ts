import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { cabeDeLado, montar as montarManager, retratar, UA_IPHONE, UA_MAC } from './manager-sembrado';
import { COOKIE_PANEL_COMPLETO } from '../lib/gestion/direcciones';

// Las pantallas del panel en el teléfono con la forma de la app de Shopify (interruptor `panelMovil`): el estudio piloto
// ve la nueva y los demás la de siempre (la foto del «antes»). Recorrerlas no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';
const PILOTO = 'studio-1';

test.use({ userAgent: UA_IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });

// Lo que cambiaría algo del estudio: por la base y por las rutas del servidor. Las `rpc/` de lectura van por POST y no cuentan.
const TABLAS = /^\/rest\/v1\/(?!rpc\/)/;
const APIS = /^\/api\/(socios|clientas|reservas|sesiones|series|calendario|cierres|recibos|cobros|stripe|suscripciones|membresias|planes|productos|pos|facturas|ingresos-manuales|equipo|sustituciones|citas|configuracion|estudio|comunicaciones|campanas|gestion)(\/|$)/;

async function abrir(page: Page, studioId: string, rol = 'PROPIETARIO') {
  await montar(page);
  const escrituras: string[] = [];
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, panelMovil: true, filtrosClientas: true })));
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol } : e)))));
  page.on('request', (r) => {
    const ruta = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && (TABLAS.test(ruta) || APIS.test(ruta))) escrituras.push(`${r.method()} ${ruta}`);
  });
  return escrituras;
}

/** Que las tablas del panel digan el mismo estudio que Manager: con otro, el panel quita la marca del piloto (y hace bien). */
async function elMismoEstudio(page: Page) {
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(PILOTO)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: PILOTO })));
}

const PANTALLAS: Array<[nombre: string, ruta: string, titulo: string | RegExp]> = [
  ['clientes', 'clientas?completo=1', 'Clientes'],
  ['cobros', 'cobros?completo=1', 'Cobros'],
  ['facturas', 'cobros?tab=facturas', 'Facturas'],
  ['productos', 'productos?tab=planes', /./],
  ['equipo', 'equipo?completo=1', /./],
  ['sustituciones', 'sustituciones', /./],
  ['citas', 'citas', /./],
  ['mensajeria', 'mensajeria', /./],
  ['informes', 'informes?completo=1', /./],
  ['calendario', 'calendario?completo=1', /./],
  ['configuracion', 'configuracion?completo=1', /./],
];

test('estudio piloto: el marco nuevo en las pantallas del panel, a 390 y 320', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Una vez basta.');
  test.setTimeout(420_000);
  const escrituras = await abrir(page, PILOTO);
  for (const [nombre, ruta, titulo] of PANTALLAS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await ir(page, ruta);
    await expect(page.locator('[data-panel-movil]')).toBeAttached({ timeout: 60_000 });
    const h1 = page.locator('main h1').first();
    await expect.soft(h1, nombre).toBeVisible({ timeout: 60_000 });
    if (typeof titulo === 'string') await expect.soft(h1, nombre).toContainText(titulo);
    // Una sola forma de volver, y ninguna donde el título ya trae las vistas.
    expect.soft(await page.locator('.gm-marco[data-atras] button:visible, [data-atras-titulo] button:visible, [data-slot="page-header-back"]:visible').count(), `${nombre}: volver`).toBeLessThanOrEqual(1);
    for (const ancho of [390, 320]) {
      await page.setViewportSize({ width: ancho, height: 844 });
      await expect.soft(async () => cabeDeLado(page, `${nombre} a ${ancho}`)).toPass({ timeout: 5_000 });
      await retratar(page, `${CAPTURAS}/f1-despues-${nombre}-${ancho}.png`);
    }
  }
  expect(escrituras).toEqual([]);
});

test('Clientes: el título cambia de vista; filtrar y ordenar, en su hoja', async ({ page }) => {
  await abrir(page, PILOTO);
  await ir(page, 'clientas?completo=1');
  const titulo = page.locator('main h1 button');
  await expect(titulo).toContainText('Clientes', { timeout: 60_000 });

  // Las vistas están en el título: no se repiten debajo.
  await expect(page.getByRole('tab', { name: /^Interesad[oa]s y pruebas/ })).toHaveCount(0);
  await titulo.tap();
  const menu = page.getByRole('menu', { name: 'Vistas' });
  await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
  await retratar(page, `${CAPTURAS}/calco-clientes-vistas-390.png`);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await page.getByRole('button', { name: 'Filtrar' }).tap();
  const filtrar = page.getByRole('dialog', { name: 'Filtrar' });
  for (const n of ['Plan', 'Etiqueta', 'Frecuencia', 'Constancia', 'Le quedan', 'Más filtros']) await expect(filtrar.getByRole('combobox', { name: n, exact: true })).toBeVisible();
  await expect(filtrar.getByRole('button', { name: 'Segmentos' })).toBeVisible();
  await retratar(page, `${CAPTURAS}/calco-clientes-filtrar-390.png`);
  await filtrar.getByRole('button', { name: /^Ver \d+ cliente/ }).tap();
  await expect(filtrar).toHaveCount(0);

  await page.getByRole('button', { name: 'Ordenar', exact: true }).tap();
  const ordenar = page.getByRole('dialog', { name: 'Ordenar' });
  await ordenar.getByRole('radio', { name: 'De mayor a menor' }).tap();
  await expect(ordenar.getByRole('radio', { name: 'De mayor a menor' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(ordenar).toHaveCount(0);

  await titulo.tap();
  await menu.getByRole('menuitemradio', { name: /Interesados y pruebas/ }).tap();
  await expect(page).toHaveURL(/vista=interesadas/);
  await retratar(page, `${CAPTURAS}/calco-interesados-390.png`);
});

test('Hoy: la portada con lo de hoy y nada más, a 390 y 320, sin escribir nada', async ({ page, baseURL }) => {
  const escrituras = await abrir(page, PILOTO);
  // «Hoy» solo se abre entera con la marca del piloto: sin ella el servidor pinta la de Manager.
  await page.context().addCookies([{ name: COOKIE_PANEL_COMPLETO, value: '1', url: baseURL! }]);
  await ir(page, 'dashboard');
  await expect(page.getByRole('heading', { level: 1, name: /¿Qué sigue\?$/ })).toBeVisible({ timeout: 60_000 });
  for (const n of ['Ocupación hoy', 'Cobrado hoy', 'Este mes']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Clases de hoy', exact: true })).toBeAttached();
  // Lo demás está en su sección (Cobros, Informes, Clientes): aquí no se repite.
  for (const n of ['Atajos', 'Te deben', 'Ventas recientes', 'Lo último', 'Ingresos', 'Reservas', 'Nuevos clientes']) await expect(page.getByRole('heading', { name: n })).toHaveCount(0);
  await expect(page.getByText('Añadir un gráfico personalizado')).toHaveCount(0);
  // Lo que se toca no se rodea de azul: el foco es gris.
  const foco = await page.locator('.panel-app').evaluate((el) => getComputedStyle(el).getPropertyValue('--ring').trim());
  expect(foco).not.toMatch(/blue|#0[0-9a-f]{2}[0-9a-f]*f/i);
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect(async () => cabeDeLado(page, `hoy a ${ancho}`)).toPass({ timeout: 5_000 });
    await retratar(page, `${CAPTURAS}/calco-hoy-${ancho}.png`);
  }
  expect(escrituras).toEqual([]);
});

test('Más: el menú entero, y Clientes abre la pantalla completa', async ({ page }) => {
  await montar(page);
  await montarManager(page, { panelMovil: true, rol: 'PROPIETARIO', qrAcceso: true, sobreElPanel: { studioId: PILOTO } });
  await elMismoEstudio(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: true, panelMovil: true, filtrosClientas: true }) }));
  await page.goto('/manager/mas');
  const menu = page.getByRole('navigation', { name: 'Secciones' });
  for (const n of ['Cobros', 'Mensajería', 'Informes', 'Configuración']) await expect(menu.getByRole('link', { name: n, exact: true }).first()).toBeVisible({ timeout: 60_000 });
  // Abajo: la configuración, escanear y cerrar.
  await expect(page.locator('.gm-barra-fija').getByRole('link', { name: 'Configuración' })).toHaveAttribute('href', /\/configuracion/);
  await expect(page.locator('.gm-barra-fija').getByRole('link', { name: 'Escanear QR' })).toBeVisible();
  await expect(page.locator('.gm-barra-fija').getByRole('link', { name: 'Buscar' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Vistas de Cobros' }).tap();
  await expect(menu.getByRole('link', { name: 'Facturas', exact: true })).toBeVisible();
  await retratar(page, `${CAPTURAS}/calco-mas-390.png`);
  await menu.getByRole('link', { name: 'Clientes', exact: true }).first().tap();
  await expect(page).toHaveURL(/\/clientas/);
  await expect(page.locator('main h1 button')).toContainText('Clientes', { timeout: 60_000 });
});

test('recepción ve las vistas de su rol, no más', async ({ page }) => {
  await abrir(page, PILOTO, 'RECEPCION');
  await ir(page, 'cobros?completo=1');
  const titulo = page.locator('main h1 button');
  await expect(titulo).toBeVisible({ timeout: 60_000 });
  await titulo.tap();
  await expect(page.getByRole('menu', { name: 'Vistas' }).getByRole('menuitemradio', { name: 'Cambios del equipo' })).toHaveCount(0);
});

// El instructor no tiene panel: entra a Manager y ve a los de sus clases. El piloto no le abre ninguna vista del panel.
test('instructor: Clientes sigue siendo la suya, sin vistas del panel ni escrituras', async ({ page }) => {
  // `sobreElPanel` deja elegir el estudio: aquí, el piloto.
  await montar(page);
  const { registro } = await montarManager(page, { panelMovil: true, rol: 'INSTRUCTOR', sobreElPanel: { studioId: PILOTO } });
  await page.goto('/manager/clientes');
  await expect(page.getByRole('heading', { level: 1, name: 'Clientes' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Los de tus clases')).toBeVisible();
  await expect(page.locator('.gm-titulo-boton')).toHaveCount(0);
  for (const n of ['Filtros y etiquetas', 'Interesados y pruebas', 'Importar clientes', 'Nuevo cliente']) await expect(page.getByText(n)).toHaveCount(0);
  expect(registro.escrituras).toEqual([]);
});

// El recorrido de verdad por el servidor (`proxy.ts`): la primera visita no trae la marca, Manager la pone y vuelve a pedir la
// misma dirección. Ni un bucle, ni otra dirección en la barra.
test('primera visita sin la marca: la misma dirección acaba en la pantalla completa', async ({ page }) => {
  test.setTimeout(240_000);
  await montar(page);
  await montarManager(page, { panelMovil: true, rol: 'PROPIETARIO', sobreElPanel: { studioId: PILOTO } });
  await elMismoEstudio(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: true, panelMovil: true, filtrosClientas: true }) }));
  let cargas = 0;
  page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) cargas += 1; });
  await page.goto('/productos');
  await expect(page.locator('main h1 button')).toContainText('Membresías', { timeout: 60_000 });
  await expect(page).toHaveURL(/\/productos$/);
  expect((await page.context().cookies()).find((c) => c.name === COOKIE_PANEL_COMPLETO)?.value).toBe('1');
  expect(cargas).toBe(2);
  // Ya con la marca, cada dirección se pinta a la primera.
  for (const [ruta, titulo] of [['/clientas', 'Clientes'], ['/cobros', 'Cobros'], ['/informes', 'Informes'], ['/equipo', 'Equipo']] as const) {
    cargas = 0;
    await page.goto(ruta);
    await expect(page.locator('main h1').first(), ruta).toContainText(titulo, { timeout: 60_000 });
    // La pantalla de Manager no; la barra de abajo sí es la suya (`.gm-marco`).
    await expect(page.locator('.panel-app.gm'), ruta).toHaveCount(0);
    expect(cargas, ruta).toBe(1);
  }
  // La clase que Manager abría en su pantalla, en el calendario entero.
  await page.goto('/calendario/clase/ses_1');
  await expect(page).toHaveURL(/\/calendario\?sesion=ses_1/);
});

test('recepción en Configuración: a la de su teléfono y su cuenta, no a un bucle', async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  await montar(page);
  await montarManager(page, { panelMovil: true, rol: 'RECEPCION', sobreElPanel: { studioId: PILOTO } });
  await elMismoEstudio(page);
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol: 'RECEPCION' } : e))) }));
  await page.context().addCookies([{ name: COOKIE_PANEL_COMPLETO, value: '1', url: baseURL! }]);
  await page.goto('/configuracion');
  await expect(page).toHaveURL(/\/configuracion\?telefono=1$/, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible({ timeout: 60_000 });
});

// La tableta de pie usa la forma del teléfono junto a su menú lateral; tumbada, la del ordenador. Una prueba por pantalla y la
// foto lo último: cambiar la ventana o retratar la página entera deja al Chromium del CI sin puntero táctil desde ahí.
for (const [ancho, alto] of [[768, 1024], [1024, 768]]) {
  test.describe(`tableta a ${ancho}`, () => {
    test.use({ userAgent: UA_MAC, viewport: { width: ancho, height: alto }, isMobile: true, hasTouch: true });
    for (const [nombre, ruta] of PANTALLAS) {
      test(`${nombre}: con su menú lateral y sin desbordar`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Una vez basta.');
        test.setTimeout(120_000);
        const escrituras = await abrir(page, PILOTO);
        await ir(page, ruta);
        await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'con el dedo').toBe(true);
        await expect(page.locator('[data-titulo-vistas], [data-atras-titulo]')).toHaveCount(0);
        await expect(page.locator('[data-panel-menu]').first()).toBeVisible();
        await expect(async () => cabeDeLado(page, `${nombre} a ${ancho}`)).toPass({ timeout: 5_000 });
        await retratar(page, `${CAPTURAS}/f1-tableta-${nombre}-${ancho}.png`);
        expect(escrituras).toEqual([]);
      });
    }
  });
}

test('otro estudio: las pantallas del panel, con la forma nueva', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Una vez basta.');
  test.setTimeout(300_000);
  const escrituras = await abrir(page, STUDIO_ID);
  for (const [nombre, ruta] of PANTALLAS) {
    await ir(page, ruta);
    await expect.soft(page.locator('.panel-app[data-panel-movil]'), nombre).toBeVisible({ timeout: 60_000 });
    await expect.soft(page.locator('main h1').first(), nombre).toBeVisible();
  }
  expect(escrituras).toEqual([]);
});

test.describe('otro estudio, en el ordenador', () => {
  test.use({ userAgent: UA_MAC, viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test('el ordenador no cambia', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Una vez basta.');
    await abrir(page, STUDIO_ID);
    await ir(page, 'clientas?completo=1');
    await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-panel-movil]')).toHaveCount(0);
  });
});

/** Las pantallas del panel solo salen enteras con la marca del teléfono: sin ella el servidor pinta la de Manager. */
const conMarca = (page: Page, url: string) => page.context().addCookies([{ name: COOKIE_PANEL_COMPLETO, value: '1', url }]);

test('tirar hacia abajo en Inicio abre el hueco bajo la cabecera y vuelve a leer los datos sin escribir nada', async ({ page, baseURL }) => {
  const escrituras = await abrir(page, PILOTO);
  await conMarca(page, baseURL!);
  await ir(page, 'dashboard');
  const hueco = page.getByTestId('tirar-para-actualizar');
  await expect(page.locator('.mv-cima')).toBeVisible({ timeout: 60_000 });
  await expect(hueco).toHaveCSS('height', '0px');
  let lecturas = 0;
  page.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname.startsWith('/rest/v1/')) lecturas += 1; });
  const tocar = (tipo: string, y: number) => page.evaluate(([t, alto]) => {
    const dedo = new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: Number(alto) });
    document.body.dispatchEvent(new TouchEvent(String(t), { bubbles: true, touches: t === 'touchend' ? [] : [dedo], changedTouches: [dedo] }));
  }, [tipo, y] as const);
  await tocar('touchstart', 200);
  await tocar('touchmove', 300);
  await tocar('touchmove', 520);
  await expect(hueco).not.toHaveCSS('height', '0px');
  await tocar('touchend', 520);
  await expect.poll(() => lecturas).toBeGreaterThan(0);
  await expect(hueco).toHaveCSS('height', '0px');
  expect(escrituras).toEqual([]);
});

test('tirar: un gesto anulado no relee y una lectura que falla no vacía la pantalla', async ({ page, baseURL }) => {
  await abrir(page, PILOTO);
  await conMarca(page, baseURL!);
  await ir(page, 'clientas');
  const hueco = page.getByTestId('tirar-para-actualizar');
  const filas = page.locator('main');
  await expect(hueco).toHaveCount(1, { timeout: 60_000 });
  await page.waitForLoadState('networkidle');
  const antes = await filas.innerText();
  let lecturas = 0;
  await page.route((u) => u.pathname.startsWith('/rest/v1/'), (r) => { lecturas += 1; return r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"caido"}' }); });
  const tocar = (tipo: string, y: number) => page.evaluate(([t, alto]) => {
    const dedo = new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: Number(alto) });
    document.body.dispatchEvent(new TouchEvent(String(t), { bubbles: true, touches: t === 'touchend' || t === 'touchcancel' ? [] : [dedo], changedTouches: [dedo] }));
  }, [tipo, y] as const);
  const tirar = async (fin: string) => { await tocar('touchstart', 200); await tocar('touchmove', 300); await tocar('touchmove', 520); await tocar(fin, 520); };
  await tirar('touchcancel');
  await expect(hueco).toHaveCSS('height', '0px');
  expect(lecturas).toBe(0);
  await tirar('touchend');
  await expect.poll(() => lecturas).toBeGreaterThan(0);
  await expect(hueco).toHaveCSS('height', '0px', { timeout: 60_000 });
  await expect(filas).toHaveText(antes, { useInnerText: true });
});

test('tirar: si la sede activa ya es otra al acabar de leer, la pantalla no cambia', async ({ page, baseURL }) => {
  await abrir(page, PILOTO);
  await conMarca(page, baseURL!);
  await ir(page, 'clientas');
  const hueco = page.getByTestId('tirar-para-actualizar');
  await expect(hueco).toHaveCount(1, { timeout: 60_000 });
  await page.waitForLoadState('networkidle');
  const antes = await page.locator('main').innerText();
  let preguntas = 0;
  await page.route((u) => u.pathname === '/rest/v1/rpc/current_studio_id', (r) => { preguntas += 1; return r.fulfill({ contentType: 'application/json', body: '"otra-sede"' }); });
  await page.route((u) => u.pathname === '/rest/v1/socios', (r) => r.fulfill({ contentType: 'application/json', body: '[]' }));
  const tocar = (tipo: string, y: number) => page.evaluate(([t, alto]) => {
    const dedo = new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: Number(alto) });
    document.body.dispatchEvent(new TouchEvent(String(t), { bubbles: true, touches: t === 'touchend' ? [] : [dedo], changedTouches: [dedo] }));
  }, [tipo, y] as const);
  await tocar('touchstart', 200); await tocar('touchmove', 300); await tocar('touchmove', 520); await tocar('touchend', 520);
  await expect.poll(() => preguntas).toBeGreaterThan(0);
  await expect(hueco).toHaveCSS('height', '0px', { timeout: 60_000 });
  await expect(page.locator('main')).toHaveText(antes, { useInnerText: true });
});
