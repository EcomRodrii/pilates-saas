import { test, expect } from '@playwright/test';
import { cabeDeLado, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Capturas, con datos inventados, de las pantallas del panel que se abren desde Manager en el teléfono: para revisarlas y para
// que ninguna se salga de lado. Van en la carpeta de capturas que el CI ya sube.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 600_000 });

const PANTALLAS: Array<[nombre: string, ruta: string]> = [
  ['configuracion', '/configuracion'],
  ['mas', '/manager/mas'],
  ['reservas', '/configuracion?tab=reservas'],
  ['comunicacion', '/configuracion?tab=comunicacion'],
  ['avisos', '/configuracion?tab=comunicacion&abrir=avisos-del-movil'],
  ['correos', '/configuracion?tab=comunicacion&abrir=correos-automaticos'],
  ['tipos-de-clase', '/configuracion?tab=clases&abrir=tipos-de-clase'],
  ['catalogo', '/productos?tab=planes'],
  ['cuota-nueva', '/productos?tab=planes&nueva=1'],
  ['cuota-editar', '/productos?tab=planes&editar=pl-mensual'],
  ['mensajeria', '/mensajeria'],
  ['facturas', '/cobros?tab=facturas'],
];

test('capturas a 375 y 320 de las pantallas recuperadas', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Una vez basta.');
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  for (const [nombre, ruta] of PANTALLAS) {
    for (const ancho of [375, 320]) {
      await page.setViewportSize({ width: ancho, height: 812 });
      await page.goto(ruta);
      await expect(page.locator('main, .gm').first()).toBeVisible({ timeout: 60_000 });
      // Que se vayan los esqueletos de carga antes de retratar.
      await expect(page.locator('.animate-pulse')).toHaveCount(0, { timeout: 30_000 }).catch(() => {});
      await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/${nombre}-${ancho}.png`, fullPage: true });
      await expect.soft(async () => cabeDeLado(page, `${nombre} a ${ancho}`)).toPass({ timeout: 5_000 });
    }
  }
});
