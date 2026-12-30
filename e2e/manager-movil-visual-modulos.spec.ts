import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, montar, UA_IPHONE, retratar } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Los demás módulos del panel abiertos desde Manager en el teléfono, con datos inventados: ninguno se sale de lado, y quedan
// retratados en la carpeta de capturas que el CI ya sube.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 600_000 });

const PANTALLAS: Array<[nombre: string, ruta: string]> = [
  ['configuracion', '/configuracion'],
  ['salas', '/configuracion?tab=salas'],
  ['plantillas-correo', '/configuracion?tab=plantillas'],
  ['fidelizacion', '/configuracion?tab=niveles'],
  ['avisos', '/notificaciones'],
  ['mensajeria', '/mensajeria'],
  ['conversaciones', '/mensajeria?tab=conversaciones'],
  ['cobros-deudas', '/cobros?tab=deudas'],
  ['cobros-cobrado', '/cobros?tab=cobrado'],
  ['facturas', '/cobros?tab=facturas'],
  ['rendimiento-equipo', '/equipo/rendimiento'],
  ['tiempo-trabajado', '/equipo/tiempo-trabajado'],
  ['liquidaciones', '/equipo/liquidaciones'],
  ['informes-dinero', '/informes?pestana=dinero'],
  ['informes-clases', '/informes?pestana=clases'],
  ['sustituciones', '/sustituciones'],
  ['clases-online', '/ondemand'],
  ['citas', '/citas'],
];

async function abrir(page: Page) {
  await montarPanel(page);
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
}

for (const ancho of [390, 375, 320]) {
  test(`ningún módulo se sale de lado a ${ancho}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Una vez basta.');
    await page.setViewportSize({ width: ancho, height: 812 });
    await abrir(page);
    for (const [nombre, ruta] of PANTALLAS) {
      await page.goto(ruta);
      // Unas son el panel dentro del marco y otras pantallas de Manager.
      await expect(page.locator('[data-panel-contenido], .gm').first(), nombre).toBeVisible({ timeout: 60_000 });
      if (nombre === 'configuracion') await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeVisible({ timeout: 60_000 });
      await retratar(page, `test-results/capturas-rendimiento/manager-movil/${nombre}-${ancho}.png`);
      await expect.soft(async () => cabeDeLado(page, `${nombre} a ${ancho}`)).toPass({ timeout: 5_000 });
    }
  });
}
