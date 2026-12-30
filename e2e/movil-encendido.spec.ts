import { test, expect, type Page } from '@playwright/test';
import { montar as montarPanel, EQUIPO, PLANES, STUDIO_ID, STUDIO_ROW, UID } from './panel-sembrado';
import { montar, UA_MAC, type Rol } from './manager-sembrado';
import { interruptoresDe } from '../lib/estudio/interruptores';

// El panel en el teléfono con el interruptor `panelMovil` encendido, como lo verá cualquier estudio.
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
test.use({ userAgent: UA_IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
test.describe.configure({ timeout: 240_000 });

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const INTERRUPTORES = '/api/estudio/interruptores';

async function abrir(page: Page, rol: Rol, ruta: string, contestar = true) {
  await montarPanel(page);
  await montar(page, { rol, panelMovil: true, sobreElPanel: { studioId: STUDIO_ID } });
  if (rol !== 'PROPIETARIO') {
    await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, owner_auth_user_id: 'otra-persona' })));
    await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO.map((e) => (e.auth_user_id === UID ? { ...e, rol } : e)))));
  }
  if (contestar) await page.goto(ruta);
}

const panel = (page: Page) => page.locator('.panel-app[data-panel-movil]');
const antiguo = (page: Page) => page.locator('.panel-app.gm main h1');
const sinDesborde = async (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('mientras no contesta el interruptor hay un esqueleto, nunca la pantalla de antes', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  let soltar = () => {};
  const espera = new Promise<void>((s) => { soltar = s; });
  await page.route((u) => u.pathname === INTERRUPTORES, async (r) => { await espera; await r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: true })); });
  await page.goto('/clientas');
  await expect(page.getByTestId('esqueleto-movil')).toBeVisible({ timeout: 60_000 });
  await expect(antiguo(page)).toHaveCount(0);
  soltar();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('main h1').first()).toContainText('Clientes');
  await expect(antiguo(page)).toHaveCount(0);
});

test('si el interruptor no contesta bien, sale la forma nueva; con un «no», la de antes', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(json({ error: 'No autorizado' }, 401)));
  await page.goto('/clientas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });

  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: false })));
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies({ name: 'tentare_panel_movil' });
  await page.goto('/clientas');
  await expect(antiguo(page)).toContainText('Clientes', { timeout: 60_000 });
});

const CLAVE = `tentare-interruptores:${STUDIO_ID}`;
const cacheVieja = (page: Page) => page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ d: { panelNuevo: true, shellNuevo: true }, t: Date.now() })), CLAVE);

test('con lo recordado de antes y sin red al preguntar, sale la forma nueva', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  await cacheVieja(page);
  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.abort('failed'));
  await page.goto('/clientas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(antiguo(page)).toHaveCount(0);
});

test.describe('en el ordenador', () => {
  test.use({ userAgent: UA_MAC, viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false });
  test('con lo recordado de antes, al estrechar la ventana se pregunta y sale la forma del teléfono', async ({ page }) => {
    await montarPanel(page);
    await cacheVieja(page);
    await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: true })));
    await page.goto('/clientas');
    await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.panel-app[data-panel-movil]')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('esqueleto-movil')).toHaveCount(0);
  });

  test('lo recordado de antes no hace preguntar otra vez, ni trae la forma del teléfono', async ({ page }) => {
    await montarPanel(page);
    await cacheVieja(page);
    let preguntas = 0;
    await page.route((u) => u.pathname === INTERRUPTORES, async (r) => { preguntas += 1; await r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: true })); });
    await page.goto('/clientas');
    await expect(page.locator('aside[data-panel-menu]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
    expect(preguntas).toBe(0);
    await expect(page.locator('[data-panel-movil]')).toHaveCount(0);
  });
});

/** Las tarifas como las contesta la base: el alta, 201; la edición, la fila tocada. Se guarda lo que se envió. */
async function tarifas(page: Page) {
  const filas: Array<Record<string, unknown>> = PLANES.map((p) => ({ ...p }));
  const altas: Array<Record<string, unknown>> = [];
  const cambios: Array<{ id: string; cuerpo: Record<string, unknown> }> = [];
  await page.route('**/rest/v1/plan_tipos_clase**', (r) => r.fulfill(json([])));
  await page.route('**/rest/v1/planes_tarifa**', async (r) => {
    const q = r.request();
    if (q.method() === 'POST') {
      const fila = [q.postDataJSON()].flat()[0] as Record<string, unknown>;
      altas.push(fila); filas.push(fila);
      return r.fulfill(json([], 201));
    }
    if (q.method() === 'PATCH') {
      const id = decodeURIComponent(q.url().match(/[?&]id=eq\.([^&]+)/)?.[1] ?? '');
      const cuerpo = q.postDataJSON() as Record<string, unknown>;
      cambios.push({ id, cuerpo });
      Object.assign(filas.find((f) => f.id === id) ?? {}, cuerpo);
      return r.fulfill(json([{ id }]));
    }
    return r.fulfill(json(filas));
  });
  return { altas, cambios };
}

test('con lo recordado de antes, un teléfono más ancho que la forma móvil también pregunta y no se queda esperando', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  await cacheVieja(page);
  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: true })));
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/clientas');
  await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('esqueleto-movil')).toHaveCount(0);
});

for (const [caso, respuesta] of [
  ['un 401', { status: 401, contentType: 'application/json', body: '{"error":"No autorizado"}' }],
  ['un JSON roto', { status: 200, contentType: 'application/json', body: '{"panelMovil": tr' }],
] as const) {
  test(`apagado por el servidor, ${caso} al volver a preguntar no lo enciende`, async ({ page }) => {
    await abrir(page, 'PROPIETARIO', '/clientas', false);
    // Recordado hace mucho: se pinta con ello y se vuelve a preguntar.
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ d: { panelNuevo: true, shellNuevo: true, panelMovil: false }, t: 0 })), CLAVE);
    await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(respuesta));
    const contestado = page.waitForResponse((r) => new URL(r.url()).pathname === INTERRUPTORES);
    await page.goto('/clientas');
    await contestado;
    await expect(antiguo(page)).toContainText('Clientes', { timeout: 60_000 });
    await page.evaluate(() => new Promise((s) => setTimeout(s, 500)));
    await expect(panel(page)).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), CLAVE)).toContain('"panelMovil":false');
  });
}

test('con un JSON roto y nada recordado, sale la forma nueva', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"panelMovil": tr' }));
  await page.goto('/clientas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
});

test('si el navegador no guarda la marca, sale la pantalla de Manager y no un esqueleto sin salida', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  await page.addInitScript(() => {
    const propio = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => propio.get!.call(document), set: (v: string) => { if (!v.startsWith('tentare_panel_movil=')) propio.set!.call(document, v); } });
  });
  await page.goto('/clientas');
  await expect(antiguo(page)).toContainText('Clientes', { timeout: 60_000 });
  await expect(page.getByTestId('esqueleto-movil')).toHaveCount(0);
});

test('con el servidor caído al comprobar la sesión, sale Manager con lo guardado y no un esqueleto', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas', false);
  let panelMovil = false;
  await page.route((u) => u.pathname === INTERRUPTORES, (r) => r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil })));
  await page.goto('/clientas');
  await expect(antiguo(page)).toContainText('Clientes', { timeout: 60_000 });

  // Segunda visita: hay copia de la sesión, el interruptor ya dice que sí y el servidor falla.
  panelMovil = true;
  await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => r.fulfill(json({ error: 'No disponible' }, 500)));
  await page.evaluate((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); }, CLAVE);
  const fallo = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/gestion/sesion');
  await page.goto('/clientas');
  await fallo;
  await expect(antiguo(page)).toContainText('Clientes', { timeout: 60_000 });
  await expect(page.getByTestId('esqueleto-movil')).toHaveCount(0);
});

test('entrando por «Más» mientras se pregunta, luego «Cobros» abre el panel', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/manager/mas', false);
  let soltar = () => {};
  const espera = new Promise<void>((s) => { soltar = s; });
  await page.route((u) => u.pathname === INTERRUPTORES, async (r) => { await espera; await r.fulfill(json({ ...interruptoresDe(STUDIO_ID, {}), panelMovil: true })); });
  await page.goto('/manager/mas');
  const cobros = page.getByRole('link', { name: 'Cobros', exact: true }).first();
  await expect(cobros).toBeVisible({ timeout: 60_000 });
  soltar();
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === 'tentare_panel_movil'), { timeout: 60_000 }).toBe(true);
  await cobros.tap();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('esqueleto-movil')).toHaveCount(0);
});

test('Membresías: un alta se guarda desde el teléfono y sale en la lista', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/productos', false);
  const { altas } = await tarifas(page);
  await page.goto('/productos');
  await page.getByRole('button', { name: 'Crear tarifa' }).tap({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Nueva tarifa' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('radio', { name: /Bono de sesiones/ }).tap();
  await page.getByLabel('Nombre', { exact: false }).first().fill('Bono 4 clases');
  await page.getByLabel('Precio', { exact: false }).first().fill('40,50');
  await page.getByLabel('Sesiones que incluye').fill('4');
  await page.getByRole('button', { name: 'Crear bono de sesiones', exact: true }).tap();

  await expect.poll(() => altas.length).toBe(1);
  expect(altas[0]).toMatchObject({ studio_id: STUDIO_ID, nombre: 'Bono 4 clases', tipo: 'BONO', precio: 40.5, sesiones: 4 });
  await expect(page.getByTestId('fila-plan-movil').filter({ hasText: 'Bono 4 clases' })).toBeVisible({ timeout: 60_000 });
});

test('Membresías: un cambio de precio se guarda desde el teléfono, y solo en esa tarifa', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/productos', false);
  const { altas, cambios } = await tarifas(page);
  await page.goto('/productos');
  await page.getByRole('button', { name: 'Acciones de Mensual ilimitado' }).tap({ timeout: 60_000 });
  await page.getByRole('menuitem', { name: 'Editar' }).tap();
  await expect(page.getByRole('heading', { name: 'Editar tarifa' })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Precio', { exact: false }).first().fill('95,50');
  await page.getByRole('button', { name: 'Guardar cambios' }).tap();

  await expect.poll(() => cambios.length).toBe(1);
  expect(cambios[0].id).toBe('pl-mensual');
  expect(cambios[0].cuerpo).toMatchObject({ nombre: 'Mensual ilimitado', precio: 95.5 });
  expect(altas).toEqual([]);
  await expect(page.getByTestId('fila-plan-movil').filter({ hasText: 'Mensual ilimitado' })).toContainText('95,50', { timeout: 60_000 });
});

test('Membresías: gerencia las ve y no puede crear ni editar', async ({ page }) => {
  await abrir(page, 'MANAGER', '/productos');
  await expect(page.getByTestId('fila-plan-movil').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Crear tarifa' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Acciones de / })).toHaveCount(0);
});

test('Cobros: recepción ve quién debe, sin las cifras del negocio', async ({ page }) => {
  await abrir(page, 'RECEPCION', '/cobros?tab=deudas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Nuevo cobro' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Cobrado en /)).toHaveCount(0);
  await page.locator('main h1 button').tap();
  await expect(page.getByRole('menu', { name: 'Vistas' }).getByRole('menuitemradio', { name: /cobrado/i })).toHaveCount(0);
  await page.goto('/cobros?tab=cobrado');
  await expect(page.locator('main h1 button')).toContainText('Cobros', { timeout: 60_000 });
  await expect(page.getByText(/Cobrado en /)).toHaveCount(0);
});

test('recepción: ni el Inicio, ni las facturas, ni las membresías enseñan totales, ni enlazan a ellos', async ({ page }) => {
  await abrir(page, 'RECEPCION', '/dashboard');
  await expect(page.getByTestId('resumen-nuevo')).toBeVisible({ timeout: 60_000 });
  for (const n of ['Cobrado hoy', 'Este mes']) await expect(page.getByText(n, { exact: true })).toHaveCount(0);

  await page.goto('/cobros?tab=facturas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('main h1 button')).toContainText('Facturas', { timeout: 60_000 });
  await expect(page.getByTestId('facturado-mes')).toHaveCount(0);
  await expect(page.getByText('Total', { exact: true })).toHaveCount(0);

  await page.goto('/cobros');
  await page.getByRole('button', { name: 'Más acciones de Cobros' }).tap({ timeout: 60_000 });
  await expect(page.getByRole('menuitem', { name: 'Abrir la caja' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Cierre del año' })).toHaveCount(0);

  await page.goto('/productos?tab=contratadas');
  await expect(page.getByTestId('buscar-contratadas')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/€ (pendientes de cobro|a cobrar)/)).toHaveCount(0);

  await page.goto('/informes');
  await expect(page).not.toHaveURL(/\/informes/, { timeout: 60_000 });
});

test('Cobros: la propietaria sí tiene sus cifras', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/cobros');
  await expect(page.getByText(/Cobrado en /).first()).toBeVisible({ timeout: 60_000 });
});

test('navegar y girar el teléfono: la misma forma, sin desbordes', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  // Cobros no tiene sitio en la barra nueva: va en «Más», con el resto del menú.
  const barra = page.getByRole('navigation', { name: 'Secciones' });
  await barra.getByRole('link', { name: 'Más' }).tap();
  await expect(page).toHaveURL(/\/manager\/mas/, { timeout: 60_000 });
  await page.getByRole('link', { name: 'Cobros', exact: true }).first().tap();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('main h1').first()).toContainText('Cobros', { timeout: 60_000 });
  for (const talla of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(talla);
    await expect(panel(page)).toBeVisible();
    // Desde 768 de ancho (el teléfono tumbado) se navega con el menú lateral, como la tableta de pie.
    await expect(talla.width < 768 ? barra : page.locator('[data-panel-menu]').first()).toBeVisible();
    await expect(antiguo(page)).toHaveCount(0);
    await sinDesborde(page);
  }
});

test('Configuración: las categorías y un tipo de clase nuevo', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/configuracion');
  await expect(page.getByRole('searchbox', { name: 'Buscar un ajuste' })).toBeVisible({ timeout: 60_000 });
  for (const nombre of [/Cómo reservan/, /Cobros y facturas/, /Usuarios y permisos/]) await expect(page.getByRole('link', { name: nombre }).first()).toBeAttached();
  await sinDesborde(page);
  await page.goto('/configuracion?tab=clases&abrir=tipos-de-clase');
  await page.getByRole('button', { name: 'Nuevo tipo de clase' }).first().tap({ timeout: 60_000 });
  await expect(page.getByText('Nuevo tipo de clase').last()).toBeVisible();
});
