import { test, expect } from '@playwright/test';
import { montar, ir, EQUIPO } from './panel-sembrado';

// Quien abre una pantalla que su rol no tiene acaba en Inicio, no en «Algo se ha roto». Hay que probarlo en la SEGUNDA
// visita: con lo del estudio ya recordado, el menú pinta «Primeros pasos» en el mismo instante en que se decide redirigir.
for (const [nombre, ventana] of [['ordenador', { width: 1280, height: 800 }], ['ventana estrecha', { width: 390, height: 844 }]] as const) {
  test(`recepción abre Configuración y vuelve a Inicio (${nombre})`, async ({ page }) => {
    await page.setViewportSize(ventana);
    await montar(page);
    await page.route('**/rest/v1/instructores**', (r) => r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol: 'RECEPCION' } : e))),
    }));
    const errores: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error' && m.text().includes('useTour')) errores.push(m.text()); });
    await ir(page, 'calendario');
    for (const ruta of ['/configuracion', '/configuracion?tab=reservas']) {
      await page.goto(ruta);
      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
      await expect(page.locator('main h1').first()).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Algo se ha roto' })).toHaveCount(0);
    }
    expect(errores).toEqual([]);
  });
}
