import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, montar, UA_IPHONE, type Rol } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Lo que el panel tiene y Manager no pinta se abre desde el móvil (P1, 28-dic-2026): desde Configuración, «Más» y
// Membresías, hasta el editor de verdad. Sin teclear direcciones.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36';

async function abrir(page: Page, rol: Rol, ruta: string) {
  await montarPanel(page);
  await montar(page, { rol, sobreElPanel: { studioId: STUDIO_ID } });
  await page.goto(ruta);
}

for (const [telefono, ua] of [['iPhone', UA_IPHONE], ['Android', UA_ANDROID]] as const) {
  test.describe(telefono, () => {
    test.use({ userAgent: ua });

    test('Configuración ofrece todas las categorías y abre tipos de clase y notificaciones', async ({ page }) => {
      await abrir(page, 'PROPIETARIO', '/configuracion');
      const tipos = page.getByRole('link', { name: 'Tipos de clase', exact: true });
      await expect(tipos).toBeVisible({ timeout: 60_000 });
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
