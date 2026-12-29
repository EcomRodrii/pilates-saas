import { test, expect } from '@playwright/test';
import { cabeDeLado, clase, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Lo que la pantalla corta de Manager no tiene sigue al alcance desde el teléfono, pedido a propósito, y con vuelta.
test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

const PANTALLAS = [
  ['/calendario', 'Calendario completo'], ['/clientas', 'Importar, etiquetas y más'], ['/cobros', 'Todas las opciones de cobros'],
  ['/equipo', 'Todas las opciones del equipo'], ['/informes', 'Informes completos'], ['/productos', 'Todas las opciones de cuotas y bonos'],
] as const;

test('cada pantalla corta abre la completa del panel en el mismo teléfono', async ({ page }) => {
  // Las dos siembras: la de Manager para la pantalla corta y la del panel para la completa (si no, no confirma el rol).
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  for (const [ruta, texto] of PANTALLAS) {
    await page.goto(ruta);
    const fila = page.getByRole('link', { name: texto });
    await expect(fila, ruta).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/paridad-${ruta.slice(1)}-corta.png`, fullPage: true });
    await fila.tap();
    await expect(page.locator('[data-panel-contenido]'), ruta).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.gm-esqueleto:visible'), ruta).toHaveCount(0);
    await cabeDeLado(page, `${ruta} completa`);
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/paridad-${ruta.slice(1)}-completa.png`, fullPage: true });
  }
});

test('Ajustes: lo de cada día a la vista, agrupado por tarea', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/configuracion');
  for (const nombre of ['Tipos de clase', 'Salas', 'Horario', 'Cómo reservan', 'Cuándo se cobra la cuota']) {
    await expect(page.getByRole('link', { name: nombre, exact: true }), nombre).toBeVisible({ timeout: 60_000 });
  }
  await cabeDeLado(page, 'ajustes');
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/paridad-ajustes.png', fullPage: true });
});

test('el instructor no recibe accesos al panel', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR' });
  await page.goto('/calendario');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Calendario completo' })).toHaveCount(0);
});

test('la clase de una serie ofrece editar la serie y lleva a su formulario', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180, { serie: true })], alumnas: [] });
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Editar clase' }).tap({ timeout: 60_000 });
  const menu = page.getByRole('dialog', { name: 'Editar clase' });
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/paridad-clase-menu.png' });
  await menu.getByRole('button', { name: /Editar la serie/ }).tap();
  await expect(page).toHaveURL(/\/calendario\?sesion=c-futura&completo=1&editar=1/);
});
