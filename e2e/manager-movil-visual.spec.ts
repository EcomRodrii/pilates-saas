import { test, expect, type Locator, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, PLANES, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';

// Las pantallas del panel que se abren desde Manager en el teléfono, con datos inventados: botones que se aciertan con el dedo,
// nada que se salga de lado y capturas (van en la carpeta que el CI ya sube).

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 600_000 });

const ANCHOS = [390, 375, 320] as const;

async function abrir(page: Page, ruta: string) {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await page.goto(ruta);
}

/** Alto mínimo de 44 px (lo que un dedo acierta) y dentro de la pantalla. */
async function seToca(boton: Locator, ancho: number, que: string) {
  await expect(boton, que).toBeVisible({ timeout: 60_000 });
  // Se espera: un cajón que aún está entrando mide fuera de la pantalla.
  await expect(async () => {
    const caja = (await boton.boundingBox())!;
    expect(caja.height, `${que}: alto`).toBeGreaterThanOrEqual(44);
    expect(caja.x, `${que}: izquierda`).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width, `${que}: derecha a ${ancho}`).toBeLessThanOrEqual(ancho + 0.5);
  }).toPass({ timeout: 10_000 });
}

test('crear una cuota: volver, descartar y crear se tocan y siguen a la vista al bajar', async ({ page }) => {
  await abrir(page, '/productos?tab=planes&nueva=1');
  const editor = page.getByRole('dialog', { name: 'Nueva tarifa' });
  const crear = editor.getByRole('button', { name: /^Crear / });
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 700 });
    for (const [boton, que] of [[editor.getByRole('button', { name: 'Volver a Membresías' }), 'volver'], [editor.getByRole('button', { name: 'Descartar' }), 'descartar'], [crear, 'crear']] as const) {
      await seToca(boton, ancho, que);
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(crear).toBeInViewport();
    await cabeDeLado(page, `cuota nueva a ${ancho}`);
  }
});

test('tipos de clase: el formulario tiene «Cerrar» y «Crear» del tamaño de un dedo', async ({ page }) => {
  await abrir(page, '/configuracion?tab=clases&abrir=tipos-de-clase');
  await page.getByRole('button', { name: 'Nuevo tipo de clase' }).first().tap({ timeout: 60_000 });
  const formulario = page.getByRole('dialog', { name: 'Nuevo tipo de clase' });
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 700 });
    await seToca(formulario.getByRole('button', { name: 'Cerrar' }), ancho, 'cerrar');
    await seToca(formulario.getByRole('button', { name: 'Crear tipo de clase' }), ancho, 'crear');
    await cabeDeLado(page, `tipo de clase a ${ancho}`);
  }
});

test('un ajuste en su cajón: «Volver», «Cancelar» y «Guardar» del tamaño de un dedo', async ({ page }) => {
  await abrir(page, '/configuracion?tab=reservas');
  await page.locator('#reservar').tap({ timeout: 60_000 });
  const cajon = page.getByRole('dialog').first();
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 700 });
    await seToca(cajon.getByRole('button', { name: 'Volver' }), ancho, 'volver');
    await seToca(cajon.getByRole('button', { name: 'Cancelar' }), ancho, 'cancelar');
    await seToca(cajon.getByRole('button', { name: 'Guardar', exact: true }), ancho, 'guardar');
    await cabeDeLado(page, `cajón a ${ancho}`);
  }
});

// Guardar de verdad desde el teléfono (contra datos inventados): se cambia, se toca el botón y se comprueba qué se envía.
test('editar una cuota: el precio nuevo se guarda desde el móvil', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  const guardado: Array<Record<string, unknown>> = [];
  await page.route('**/rest/v1/planes_tarifa**', (r) => {
    if (r.request().method() === 'PATCH') { guardado.push(r.request().postDataJSON() as Record<string, unknown>); return json(r, [{ id: 'pl-mensual' }]); }
    // Al guardar la cobertura se pide el estudio de ESA tarifa: la base devuelve una sola fila.
    return json(r, new URL(r.request().url()).searchParams.get('select') === 'studio_id' ? [{ studio_id: STUDIO_ID }] : PLANES);
  });
  await page.goto('/productos?tab=planes&editar=pl-mensual');
  const editor = page.getByRole('dialog', { name: 'Editar tarifa' });
  await editor.getByLabel(/^Precio al/).fill('95', { timeout: 60_000 });
  await editor.getByRole('button', { name: 'Guardar cambios' }).tap();
  await expect(page.getByText('Tarifa actualizada')).toBeVisible({ timeout: 30_000 });
  expect(guardado.map((c) => c.precio)).toEqual([95]);
});

test('cambiar un ajuste: se guarda desde el móvil', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  const guardado: Array<Record<string, unknown>> = [];
  await page.route('**/rest/v1/studios**', (r) => {
    if (r.request().method() === 'PATCH') { guardado.push(r.request().postDataJSON() as Record<string, unknown>); return json(r, [{ id: STUDIO_ID }]); }
    return json(r, STUDIO_ROW);
  });
  await page.goto('/configuracion?tab=reservas');
  await page.locator('#cancelar-y-recuperar').tap({ timeout: 60_000 });
  const interruptor = page.getByRole('switch', { name: /Devolver la sesión del bono/ });
  await expect(interruptor).toHaveAttribute('aria-checked', 'false', { timeout: 30_000 });
  await interruptor.tap();
  await page.getByRole('dialog').first().getByRole('button', { name: 'Guardar', exact: true }).tap();
  await expect(page.getByText('Reglas de reserva guardadas')).toBeVisible({ timeout: 30_000 });
  expect(guardado.map((c) => c.cancelacion_devolver_bono_tardia)).toEqual([true]);
});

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
