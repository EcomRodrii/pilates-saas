import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Creando o editando en el teléfono no hay nada flotando encima de los campos: ni la barra de secciones ni un segundo
// «Atrás». La salida y «Guardar» son los de la propia pantalla, y se pueden tocar. No se guarda nada.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 180_000 });

async function abrir(page: Page, ruta: string) {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await page.goto(ruta);
}

async function formularioLimpio(page: Page, formulario: string, guardar: RegExp, nombre: string) {
  const dialogo = page.getByRole('dialog', { name: formulario });
  await expect(dialogo).toBeVisible({ timeout: 60_000 });
  for (const ancho of [390, 375, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Atrás', exact: true })).toHaveCount(0);
    const boton = dialogo.getByRole('button', { name: guardar });
    await expect(boton).toBeInViewport();
    expect((await boton.boundingBox())!.height, `${guardar} a ${ancho}`).toBeGreaterThanOrEqual(44);
    await cabeDeLado(page, `${formulario} a ${ancho}`);
    await page.screenshot({ path: `test-results/${nombre}-${ancho}.png` });
  }
}

test('nueva tarifa: sin barra encima y con un solo «volver»', async ({ page }) => {
  await abrir(page, '/productos?tab=planes&nueva=1');
  await formularioLimpio(page, 'Nueva tarifa', /^Crear /, 'nueva-tarifa');
  await expect(page.getByRole('button', { name: /^Volver a / })).toHaveCount(1);
});

test('nuevo producto: lo mismo', async ({ page }) => {
  await abrir(page, '/productos?tab=planes');
  await page.getByRole('button', { name: 'Productos de la caja' }).tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Nuevo producto' }).tap();
  await formularioLimpio(page, 'Nuevo producto', /^Crear producto$/, 'nuevo-producto');
});
