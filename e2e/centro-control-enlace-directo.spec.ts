import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Llegar a Rendimiento a por algo concreto.
//
//   · `?rec=<id>`  → abre Oportunidades, baja hasta esa situación y la resalta;
//   · `?detalle=1` → abre Oportunidades por su lista (el «Ver y decidir» del Resumen del panel);
//   · sin nada     → el Resumen, como cualquier entrada por el menú;
//   · las direcciones de antes (/centro-de-control y /automatizaciones) llevan a su pestaña.
// Se lee una vez y se quita de la dirección: volver o recargar no lo repite.
//
// Andamiaje: `panel-sembrado.ts`. Bea Ortega (soc-4) tiene la recomendación
// «rec-2», que NO es la del mensaje del día (esa es «rec-1»).
// ─────────────────────────────────────────────────────────────────────────────

const pestana = (page: Page, nombre: RegExp) => page.getByRole('tablist', { name: 'Rendimiento' }).getByRole('tab', { name: nombre });
const EN_OPORTUNIDADES = /\/rendimiento\?tab=oportunidades$/;

test('desde la ficha del cliente, «Ver en Rendimiento» lleva a SU situación, abierta y resaltada', async ({ page }) => {
  await montar(page);
  await ir(page, 'clientas/soc-4');
  const enlace = page.getByRole('link', { name: 'Ver en Rendimiento' });
  await expect(enlace).toHaveAttribute('href', '/rendimiento?tab=oportunidades&rec=rec-2', { timeout: 30_000 });
  await enlace.click();

  const situacion = page.locator('[data-recomendacion="rec-2"]');
  await expect(situacion).toBeVisible({ timeout: 30_000 });
  await expect(situacion).toHaveAttribute('data-resaltada', 'true');
  await expect(situacion).toContainText('Bea Ortega lleva 6 semanas sin venir');
  await expect(pestana(page, /^Oportunidades/)).toHaveAttribute('aria-selected', 'true');
  // Se quita de la dirección: recargar no vuelve a buscarla.
  await expect(page).toHaveURL(EN_OPORTUNIDADES);
});

test('si esa situación ya no está pendiente, se dice (no se abre sin más)', async ({ page }) => {
  await montar(page);
  await ir(page, 'rendimiento?rec=rec-que-ya-no-esta');
  await expect(page.getByText('Esa situación ya no está pendiente: se resolvió o se retiró.')).toBeVisible({ timeout: 30_000 });
});

test('«?detalle=1» abre la lista entera; sin nada, el Resumen', async ({ page }) => {
  await montar(page);
  await ir(page, 'rendimiento?detalle=1');
  await expect(page.locator('[data-recomendacion="rec-2"]')).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(EN_OPORTUNIDADES);

  await ir(page, 'rendimiento');
  await expect(pestana(page, /^Resumen/)).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Cómo va' })).toBeVisible();
  await expect(page.locator('[data-recomendacion]')).toHaveCount(0);
});

test('las direcciones de antes llevan a su pestaña, sin perder lo que se pedía', async ({ page }) => {
  await montar(page);
  await ir(page, 'centro-de-control?rec=rec-2');
  await expect(page.locator('[data-recomendacion="rec-2"]')).toHaveAttribute('data-resaltada', 'true', { timeout: 30_000 });
  await expect(page).toHaveURL(EN_OPORTUNIDADES);

  await ir(page, 'automatizaciones');
  await expect(page).toHaveURL(/\/rendimiento\?tab=autopilot$/, { timeout: 30_000 });
  await expect(pestana(page, /^Autopilot/)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Sistema autónomo')).toBeVisible();
});

// En el build de producción, el router de Next puede devolver la dirección con
// la búsqueda de la primera visita al volver a la misma ruta (ver la memoria del
// repo sobre `?tab=`): si pasara, volver por el menú buscaría otra vez.
test('volver por el menú después de un enlace directo abre el Resumen, sin repetir la búsqueda', async ({ page }) => {
  await montar(page);
  await ir(page, 'rendimiento?rec=rec-2');
  await expect(page.locator('[data-recomendacion="rec-2"]')).toHaveAttribute('data-resaltada', 'true', { timeout: 30_000 });

  await page.getByRole('link', { name: 'Resumen', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await page.getByRole('link', { name: 'Rendimiento', exact: true }).first().click();
  await expect(page).toHaveURL(/\/rendimiento$/, { timeout: 30_000 });
  await expect(pestana(page, /^Resumen/)).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
  await expect(page.getByText('Esa situación ya no está pendiente')).toHaveCount(0);
});
