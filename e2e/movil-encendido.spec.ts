import { test, expect, type Page } from '@playwright/test';
import { montar as montarPanel, EQUIPO, STUDIO_ID, STUDIO_ROW, UID } from './panel-sembrado';
import { montar, type Rol } from './manager-sembrado';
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

test('Membresías: se crea y se edita desde el teléfono', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/productos');
  await page.getByRole('button', { name: 'Crear tarifa' }).tap({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Nueva tarifa' })).toBeVisible({ timeout: 60_000 });

  await page.goto('/productos');
  await expect(page.getByTestId('fila-plan-movil').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Acciones de Mensual ilimitado' }).tap();
  await page.getByRole('menuitem', { name: 'Editar' }).tap();
  await expect(page.getByRole('heading', { name: 'Editar tarifa' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Mensual ilimitado').first()).toBeVisible();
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

test('Cobros: la propietaria sí tiene sus cifras', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/cobros');
  await expect(page.getByText(/Cobrado en /).first()).toBeVisible({ timeout: 60_000 });
});

test('navegar y girar el teléfono: la misma forma, sin desbordes', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/clientas');
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  const barra = page.getByRole('navigation', { name: 'Secciones' });
  await barra.getByRole('link', { name: 'Cobros' }).tap();
  await expect(page.locator('main h1').first()).toContainText('Cobros', { timeout: 60_000 });
  for (const talla of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(talla);
    await expect(panel(page)).toBeVisible();
    await expect(barra).toBeVisible();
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
