import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE, type Rol } from './manager-sembrado';
import { montar as montarPanel, EQUIPO, STUDIO_ID, STUDIO_ROW, UID } from './panel-sembrado';

// Lo que el panel tiene y Manager no pinta se abre desde el móvil (P1, 28-dic-2026): desde Configuración, «Más» y
// Membresías, hasta el editor de verdad. Sin teclear direcciones.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36';

const panelDelMarco = (page: Page) => page.locator('[data-panel-contenido]');

/** Los grupos de «Más» y «Toda la configuración» vienen plegados: se abren tocándolos. */
async function desplegar(page: Page) {
  const grupos = page.locator('details > summary');
  await expect(grupos.first()).toBeVisible({ timeout: 60_000 });
  for (const grupo of await grupos.all()) await grupo.tap();
}

async function abrir(page: Page, rol: Rol, ruta: string) {
  await montarPanel(page);
  await montar(page, { rol, sobreElPanel: { studioId: STUDIO_ID } });
  // El panel sembrado entra siempre como propietaria: para otro papel hay que decírselo también a lo que él lee.
  if (rol !== 'PROPIETARIO') {
    await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, owner_auth_user_id: 'otra-persona' }));
    await page.route('**/rest/v1/instructores**', (r) => json(r, EQUIPO.map((e) => (e.auth_user_id === UID ? { ...e, rol } : e))));
  }
  await page.goto(ruta);
}

for (const [telefono, ua] of [['iPhone', UA_IPHONE], ['Android', UA_ANDROID]] as const) {
  test.describe(telefono, () => {
    test.use({ userAgent: ua });

    test('Configuración ofrece todas las categorías y abre tipos de clase y notificaciones', async ({ page }) => {
      await abrir(page, 'PROPIETARIO', '/configuracion');
      const tipos = page.getByRole('link', { name: 'Tipos de clase', exact: true });
      await expect(tipos).toBeVisible({ timeout: 60_000 });
      await desplegar(page);
      for (const ancho of [390, 375, 320]) {
        await page.setViewportSize({ width: ancho, height: 844 });
        for (const nombre of ['Notificaciones en el móvil', 'Cómo reservan mis clientes', 'Cobros y facturas', 'Usuarios y permisos']) {
          await expect(page.getByRole('link', { name: nombre, exact: true })).toBeVisible();
        }
        await cabeDeLado(page, `configuración a ${ancho}`);
      }

      await tipos.tap();
      await expect(page).toHaveURL(/\/configuracion\?tab=clases&abrir=tipos-de-clase/);
      await page.getByRole('button', { name: 'Nuevo tipo de clase' }).first().tap({ timeout: 60_000 });
      await expect(page.getByText('Nuevo tipo de clase').last()).toBeVisible();

      await page.goto('/configuracion');
      await page.getByRole('link', { name: 'Notificaciones en el móvil', exact: true }).tap({ timeout: 60_000 });
      await expect(page).toHaveURL(/\/configuracion\?tab=comunicacion&abrir=avisos-del-movil/);
      await expect(page.getByRole('heading', { name: 'Avisos en el móvil' }).first()).toBeVisible({ timeout: 60_000 });
    });

    test('Membresías crea y edita con el editor del panel', async ({ page }) => {
      await abrir(page, 'PROPIETARIO', '/productos');
      await page.getByTestId('crear-tarifa').tap({ timeout: 60_000 });
      await expect(page.getByRole('heading', { name: 'Nueva tarifa' })).toBeVisible({ timeout: 60_000 });
      // El pedido se gasta: la dirección se queda en el catálogo.
      await expect(page).toHaveURL(/\/productos\?tab=planes$/);

      await page.goto('/productos');
      await page.getByTestId('membresia-manager').first().tap({ timeout: 60_000 });
      await page.getByRole('dialog').getByRole('button', { name: 'Editar' }).tap();
      await expect(page).toHaveURL(/\/productos\?tab=planes/);

      await page.goto('/productos?tab=planes&editar=pl-mensual');
      await expect(page.getByRole('heading', { name: 'Editar tarifa' })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('Mensual ilimitado').first()).toBeVisible();
    });
  });
}

test('gerencia ve lo suyo: tipos de clase sí, cobros y crear tarifas no', async ({ page }) => {
  await abrir(page, 'MANAGER', '/configuracion');
  await expect(page.getByRole('link', { name: 'Tipos de clase', exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Cobros y facturas', exact: true })).toHaveCount(0);
  await page.goto('/productos');
  await expect(page.getByTestId('membresia-manager').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crear-tarifa')).toHaveCount(0);
});

test('cerrar el editor y recargar dejan en el catálogo del panel, no en el corto de Manager', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/productos?tab=planes&nueva=1');
  await expect(page.getByRole('heading', { name: 'Nueva tarifa' })).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(panelDelMarco(page)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/productos\?tab=planes$/);
  await expect(page.getByTestId('membresia-manager')).toHaveCount(0);
});

test('quien no puede mover dinero no abre el editor ni pidiéndolo en la dirección, ni escribe nada', async ({ page }) => {
  const escrituras: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /planes_tarifa/.test(r.url())) escrituras.push(r.url()); });
  await abrir(page, 'MANAGER', '/productos?tab=planes&nueva=1');
  // La del teléfono: la tabla de escritorio también está en la página, oculta.
  const fila = page.getByTestId('fila-plan-movil').filter({ hasText: 'Mensual ilimitado' });
  await expect(panelDelMarco(page)).toBeVisible({ timeout: 60_000 });
  // La dirección se limpia cuando los datos ya están: a partir de ahí el pedido está atendido.
  await expect(page).toHaveURL(/\/productos\?tab=planes$/);
  // El catálogo a la vista: un editor abierto lo habría tapado, así que el 0 de abajo no es por llegar pronto.
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Nueva tarifa' })).toHaveCount(0);
  await page.goto('/productos?tab=planes&editar=pl-mensual');
  await expect(page).toHaveURL(/\/productos\?tab=planes$/, { timeout: 60_000 });
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Editar tarifa' })).toHaveCount(0);
  expect(escrituras).toEqual([]);
});

test('«Más» no ofrece lo que el estudio quitó de su menú', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await page.route('**/api/layout**', (r) => json(r, { orden: [], ocultos: ['/cobros'], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.goto('/manager/mas');
  await desplegar(page);
  await expect(page.getByRole('link', { name: 'Mensajería', exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('a[href^="/cobros?"]')).toHaveCount(0);
});

// Cada enlace ofrecido, abierto de verdad: ninguno rebota a una pantalla corta ni al inicio.
for (const [origen, nombre] of [['/configuracion', 'Configuración'], ['/manager/mas', '«Más»']] as const) {
  test(`todos los enlaces de ${nombre} abren el panel`, async ({ page }) => {
    test.setTimeout(600_000);
    await abrir(page, 'PROPIETARIO', origen);
    await desplegar(page);
    await expect(page.locator('a[href*="?"], a[href^="/configuracion/"], a[href="/mensajeria"]').first()).toBeVisible({ timeout: 60_000 });
    const todos = await page.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    const propios = /^\/(manager|soporte|privacidad|terminos|ayuda)|^\/(dashboard|calendario|clientas|cobros|equipo|informes|productos|configuracion)$/;
    const enlaces = [...new Set(todos.filter((h) => !propios.test(h)))];
    expect(enlaces.length).toBeGreaterThan(5);
    for (const href of enlaces) {
      await page.goto(href);
      await expect(panelDelMarco(page), href).toBeVisible({ timeout: 60_000 });
      expect(new URL(page.url()).pathname, href).toBe(new URL(href, page.url()).pathname);
    }
  });
}
