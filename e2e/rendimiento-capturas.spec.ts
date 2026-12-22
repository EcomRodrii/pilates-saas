import { test, expect } from '@playwright/test';
import { montar, ir, enOscuro, CLASE_POR_LLENAR } from './panel-sembrado';

// Revisión visual de Rendimiento con datos INVENTADOS: Vercel no construye previews de los PR
// (scripts/vercel-ignorar-build.sh), así que las imágenes salen de aquí. El CI las sube como
// artefacto `capturas-rendimiento-N`. Cada una comprueba además que hay pantalla y que nada
// obliga a desplazar la página a lo ancho.
test.describe.configure({ timeout: 60_000 });

const PESTANAS = [
  { ruta: 'rendimiento', nombre: 'Resumen' },
  { ruta: 'rendimiento?tab=oportunidades', nombre: 'Oportunidades' },
  { ruta: 'rendimiento?tab=autopilot', nombre: 'Autopilot' },
  { ruta: 'rendimiento?tab=campanas', nombre: 'Campañas y atribución' },
];
const VISTAS = [
  { vista: 'escritorio', width: 1440, height: 900, oscuro: false },
  { vista: 'movil', width: 390, height: 844, oscuro: false },
  { vista: 'oscuro', width: 1440, height: 900, oscuro: true },
];
const archivo = (n: string) => `test-results/capturas-rendimiento/${n}.png`;

for (const v of VISTAS) {
  for (const p of PESTANAS) {
    test(`${v.vista} — ${p.nombre}`, async ({ page }) => {
      await montar(page);
      if (v.oscuro) await enOscuro(page);
      await page.setViewportSize({ width: v.width, height: v.height });
      await ir(page, p.ruta);
      await expect(page.getByRole('tab', { name: new RegExp(`^${p.nombre}`) })).toHaveAttribute('aria-selected', 'true');
      await page.screenshot({ path: archivo(`${v.vista}-${PESTANAS.indexOf(p) + 1}`), fullPage: true });
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, 'la página se desplaza a lo ancho').toBeLessThanOrEqual(1);
    });
  }
}

test('escritorio — Invitar a una clase', async ({ page }) => {
  await montar(page);
  // Solo lectura: si algo intentara enviar (POST), la prueba falla.
  const envios: string[] = [];
  await page.route(u => u.pathname === `/api/rendimiento/llenar-clases/${CLASE_POR_LLENAR.sesionId}`, r => {
    if (r.request().method() !== 'GET') { envios.push(r.request().method()); return r.abort(); }
    return r.fulfill({ json: {
      clase: { id: CLASE_POR_LLENAR.sesionId, nombre: CLASE_POR_LLENAR.nombre, inicio: CLASE_POR_LLENAR.inicio, plazasLibres: 6 },
      invitadas: 0, sinCerrar: [], tope: 6, fueraDelTope: [],
      invitables: [
        { socioId: 'soc-1', nombre: 'María García', motivo: 'Suele venir a esta hora' },
        { socioId: 'soc-4', nombre: 'Bea Ortega', motivo: 'Suele venir a Mat' },
      ],
      noInvitables: [{ socioId: 'soc-3', nombre: 'Carmen Del Río', motivo: 'Suele venir a esta hora', porQue: 'No ha aceptado recibir comunicaciones' }],
    } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await ir(page, 'rendimiento?tab=oportunidades');
  await page.getByRole('button', { name: /^Invitar/ }).first().click();
  await expect(page.getByRole('dialog').getByText('Carmen Del Río')).toBeVisible();
  await page.screenshot({ path: archivo('escritorio-5-invitar') });
  expect(envios).toEqual([]);
});
