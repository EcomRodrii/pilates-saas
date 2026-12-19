import { test, expect } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';

test.describe.configure({ timeout: 120_000 });
test.use({ serviceWorkers: 'block' });

// Capturas con datos de prueba. Mismas rutas, componentes y acciones que la app.
// Además de revisar el tono, vigila los textos nuevos en móviles estrechos.
for (const ancho of [320, 390]) test(`identidad verbal sin desbordamientos a ${ancho}px`, async ({ page }) => {
  await page.setViewportSize({ width: ancho, height: 844 });
  await encenderDisenoNuevo(page);
  await sembrarSociaCompleta(page, { bono: 0 });
  await page.route('**/api/public/social/amigas*', r => r.fulfill({ json: {
    activo: true, yo: { verMisClases: false, salirEnQuienVa: false, mostrarConexion: false },
    miNombreUsuario: 'anatest', codigo: 'demo', misClases: [], solicitudes: [], enviadas: [], amigas: [],
  } }));
  await page.route('**/api/public/social/nombre-usuario*', r => r.fulfill({ json: { nombre: 'anatest', elegido: false, cambios: 0, estado: 'active', edicionDisponible: true } }));
  await page.route('**/api/public/ondemand', r => r.fulfill({ json: { activo: true, videos: [], colecciones: [], programas: [], directos: [], seguirViendo: [] } }));
  const pantallas = [
    ['', /^(Hola|Buen[oa]s \S+), Ana/, '01-inicio'],
    ['/comunidad', 'Tu Wellness Club', '02-comunidad'],
    ['/amigas', 'Amigas', '03-amigas'],
    ['/amigas/mi-perfil', 'Mi perfil', '04-perfil'],
    ['/bonos', 'Mis membresías', '05-mi-plan'],
    ['/ondemand', 'On Demand', '06-online'],
    ['/mis-reservas', 'My Journey', '07-actividad'],
  ];
  for (const [ruta, titulo, nombre] of pantallas) {
    await page.goto(`/portal/${SLUG}${ruta}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText('Cargando…', { exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (process.env.CAPTURAS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}-${ancho}.png`, fullPage: true, animations: 'disabled' });
    }
  }
});
