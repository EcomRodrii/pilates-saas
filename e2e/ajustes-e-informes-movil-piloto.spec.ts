import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { cabeDeLado, montar as montarManager, retratar, UA_IPHONE, type Rol } from './manager-sembrado';

// Informes, Configuración y «Ocultar cifras» en el teléfono (piloto), y las pantallas del panel en la tableta.
// Lo mismo que en el ordenador; mirar, abrir y ocultar no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';
const PILOTO = 'studio-1';

async function abrir(page: Page, ruta: string, { studioId = PILOTO, rol = 'PROPIETARIO' } = {}) {
  await montar(page);
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, panelMovil: true, filtrosClientas: true })));
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol } : e)))));
  const escrituras: string[] = [];
  page.on('request', (r) => {
    const donde = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && (/^\/rest\/v1\/(?!rpc\/)/.test(donde) || /^\/api\/(sesiones|series|reservas|equipo|recibos|cobros|estudio|configuracion|citas|stripe)(\/|$)/.test(donde))) escrituras.push(`${r.method()} ${donde}`);
  });
  await ir(page, ruta);
  return escrituras;
}

async function fotos(page: Page, nombre: string) {
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await cabeDeLado(page, `${nombre} a ${ancho}`);
    await retratar(page, `${CAPTURAS}/${nombre}-${ancho}.png`);
  }
}

test.describe('teléfono', () => {
  test.use({ userAgent: UA_IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  test.describe.configure({ timeout: 180_000 });

  test('Informes: el periodo en una línea, sus cinco vistas en el título y las descargas', async ({ page }) => {
    const escrituras = await abrir(page, 'informes?completo=1');
    const tramo = page.getByTestId('informe-periodo');
    await expect(tramo).toBeVisible({ timeout: 60_000 });
    const esteMes = await tramo.textContent();
    await page.getByRole('button', { name: 'Periodo anterior' }).tap();
    await expect(tramo).not.toHaveText(esteMes!);
    await page.getByRole('button', { name: 'Periodo siguiente' }).tap();
    await expect(tramo).toHaveText(esteMes!);
    await fotos(page, 'f4-despues-informes');

    // Los cuatro tramos del ordenador, también la semana.
    const cada = page.getByRole('combobox', { name: 'Periodo' });
    await expect(cada.locator('option')).toHaveText(['Semana', 'Mes', 'Trimestre', 'Año']);
    await cada.selectOption({ label: 'Trimestre' });
    await expect(tramo).not.toHaveText(esteMes!);

    // Lo que se descarga y el cierre, en «⋯».
    await page.getByRole('button', { name: 'Más acciones' }).tap();
    const mas = page.getByRole('dialog');
    for (const n of [/Lo cobrado \(para Excel\)/, /Imprimir/, /Cierre para la gestoría/]) await expect(mas.getByText(n)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mas).toBeHidden();

    for (const [vista, bloque] of [['dinero', 'informe-dinero'], ['clases', 'informe-clases'], ['clientas', 'informe-clientas'], ['bonos', 'informe-bonos']]) {
      await ir(page, `informes?pestana=${vista}`);
      await expect(page.locator(`#${bloque}`)).toBeVisible({ timeout: 60_000 });
      await fotos(page, `f4-despues-informes-${vista}`);
    }
    // Qué cuenta cada bloque sigue estando, a un toque.
    const info = page.getByRole('button', { name: /^Qué cuenta «/ }).first();
    await info.tap();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(escrituras).toEqual([]);
  });

  test('Configuración: el inicio, una sección, lo que se edita y una herramienta', async ({ page }) => {
    const escrituras = await abrir(page, 'configuracion?completo=1');
    const buscar = page.getByRole('searchbox', { name: 'Buscar un ajuste' });
    await expect(buscar).toBeVisible({ timeout: 60_000 });
    await fotos(page, 'f4-despues-configuracion');
    // Lo de este aparato y la cuenta (sesión, borrarla) solo lo tiene Manager: la Configuración entera lleva ahí.
    await expect(page.getByRole('link', { name: /^Este teléfono/ })).toHaveAttribute('href', '/configuracion?telefono=1');
    await buscar.fill('IVA');
    await expect(page.getByRole('list', { name: 'Resultados de la búsqueda' }).getByRole('link').first()).toBeVisible();

    await ir(page, 'configuracion?tab=reservas');
    const volver = page.getByRole('button', { name: 'Volver a Configuración' });
    await expect(volver).toBeVisible({ timeout: 60_000 });
    // La cabecera de la pantalla queda para quien la oye: ni se ve ni deja un hueco arriba.
    expect((await page.locator('[data-cabecera-seccion]').boundingBox())!.y).toBeLessThan(80);
    for (const eje of ['width', 'height'] as const) expect((await volver.boundingBox())![eje]).toBeGreaterThanOrEqual(44);
    await fotos(page, 'f4-despues-configuracion-reservas');
    // El apartado entra animado (no en seco) y al acabar no deja nada puesto, para que lo `fixed` de dentro siga en la ventana.
    const apartado = page.locator('[data-config-raiz] section.tab-content-in').first();
    expect(await apartado.evaluate((e) => getComputedStyle(e).animationName)).toBe('mv-apartado-entra');
    await expect.poll(() => apartado.evaluate((e) => getComputedStyle(e).translate)).toBe('none');

    await page.locator('#cancelar-y-recuperar').tap();
    const editor = page.getByRole('dialog', { name: 'Cancelar y recuperar' });
    await expect(editor).toBeVisible();
    await retratar(page, `${CAPTURAS}/f4-despues-configuracion-editor-320.png`);
    await editor.getByRole('button', { name: 'Volver' }).tap();
    await expect(editor).toBeHidden();

    await ir(page, 'configuracion?tab=clases&abrir=tipos-de-clase');
    await expect(page.locator('#herramienta-titulo')).toBeVisible({ timeout: 60_000 });
    // Cada tipo se edita tocándolo; lo demás que se le hace, en «⋯».
    await expect(page.getByRole('button', { name: /^Editar / }).first()).toBeVisible();
    await page.getByRole('button', { name: /^Más acciones de / }).first().tap();
    for (const n of ['Editar', 'Duplicar', 'Archivar', 'Eliminar']) await expect(page.getByRole('menuitem', { name: n, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await fotos(page, 'f4-despues-configuracion-herramienta');
    expect(escrituras).toEqual([]);
  });

  for (const rol of ['PROPIETARIO', 'RECEPCION'] as Rol[]) {
    test(`Más: «Ocultar cifras» difumina el dinero y se recuerda (${rol})`, async ({ page }) => {
      await montar(page);
      await montarManager(page, { panelMovil: true, rol, sobreElPanel: { studioId: PILOTO } });
      // El panel y Manager, el mismo estudio: con dos distintos se devuelven la pantalla el uno al otro.
      const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
      await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(PILOTO)));
      await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: PILOTO })));
      await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, panelMovil: true, filtrosClientas: true })));
      await page.goto('/manager/mas');
      await page.getByRole('button', { name: 'Ocultar cifras' }).tap({ timeout: 60_000 });
      // Cerrar sesión y borrar la cuenta, para cualquier rol: quien abre Configuración llega desde ella; quien no, desde aquí.
      const telefono = page.getByRole('link', { name: 'Este teléfono y tu cuenta' });
      if (rol === 'PROPIETARIO') {
        await expect(telefono).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Vistas de Configuración' })).toHaveCount(0);
      } else await expect(telefono).toHaveAttribute('href', '/configuracion?telefono=1');
      await expect(page.getByRole('button', { name: 'Mostrar cifras' })).toBeVisible();
      await retratar(page, `${CAPTURAS}/f4-despues-mas-${rol}-390.png`);
      expect(await page.evaluate(() => localStorage.getItem('panel-privacidad'))).toBe('1');
      if (rol === 'PROPIETARIO') {
        await page.goto('/cobros');
        const cobrado = page.locator('.mv-cifras strong > span').first();
        await expect(cobrado).toHaveCSS('filter', /blur/, { timeout: 60_000 });
        await retratar(page, `${CAPTURAS}/f4-despues-cifras-ocultas-390.png`);
      }
      await page.goto('/manager/mas');
      await page.getByRole('button', { name: 'Mostrar cifras' }).tap({ timeout: 60_000 });
      await expect(page.getByRole('button', { name: 'Ocultar cifras' })).toBeVisible();
    });
  }

  test('Más: el instructor no tiene «Ocultar cifras» (no ve ninguna)', async ({ page }) => {
    await montar(page);
    await montarManager(page, { panelMovil: true, rol: 'INSTRUCTOR', sobreElPanel: { studioId: PILOTO } });
    await page.goto('/manager/mas');
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /cifras/ })).toHaveCount(0);
  });
});

// Una prueba por pantalla y la foto lo último: cambiar la ventana o retratar la página entera deja al Chromium del CI sin
// puntero táctil desde ahí.
const PANTALLAS_TABLETA = [
    ['clientes', 'clientas'], ['cobros', 'cobros'], ['productos', 'productos'], ['con-plan', 'productos?tab=contratadas'], ['regalo', 'productos?tab=regalo'], ['caja', 'productos?tab=pos'], ['calendario', 'calendario'], ['equipo', 'equipo'], ['citas', 'citas'],
    ['mensajeria', 'mensajeria'], ['informes', 'informes'], ['configuracion', 'configuracion'], ['configuracion-reservas', 'configuracion?tab=reservas'],
];
for (const [ancho, alto] of [[768, 1024], [1024, 768]]) {
  test.describe(`tableta a ${ancho}`, () => {
    test.use({ viewport: { width: ancho, height: alto }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });

    for (const [nombre, ruta] of PANTALLAS_TABLETA) {
      test(`${nombre}: entera, sin desbordar`, async ({ page }) => {
        test.setTimeout(120_000);
        const escrituras = await abrir(page, ruta);
        await expect(page.locator('main h1').first()).toBeAttached({ timeout: 60_000 });
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'con el dedo').toBe(true);
        await expect(async () => cabeDeLado(page, `${nombre} a ${ancho}`)).toPass({ timeout: 8_000 });
        if (nombre === 'productos') {
          // El menú lateral trae el ojo de las cifras, de pie y tumbada.
          await expect(page.getByRole('button', { name: /Ocultar cifras/ }).filter({ visible: true }).first()).toBeVisible();
        }
        if (nombre === 'productos' && ancho === 768) {
          // De pie, las tarifas van en lista: con su precio y sus acciones a la vista, no cortados por la derecha.
          const tarifa = page.getByTestId('fila-plan-movil').first();
          await expect(tarifa).toBeVisible({ timeout: 60_000 });
          await expect(tarifa.getByRole('button', { name: /^Acciones de/ })).toBeInViewport({ ratio: 1 });
          await expect(page.getByTestId('fila-plan').first()).toBeHidden();
        }
        await retratar(page, `${CAPTURAS}/f4-tableta-${nombre}-${ancho}.png`);
        expect(escrituras).toEqual([]);
      });
    }
  });
}

// Abierto a todos: otro estudio ve la misma forma nueva, sin escribir nada.
test.describe('otro estudio, en el teléfono', () => {
  test.use({ userAgent: UA_IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  test('Informes y Configuración, con el panel nuevo', async ({ page }) => {
    const escrituras = await abrir(page, 'informes?completo=1', { studioId: STUDIO_ID });
    for (const ruta of ['informes?completo=1', 'configuracion?completo=1', 'configuracion?tab=reservas']) {
      await ir(page, ruta);
      await expect(page.locator('.panel-app[data-panel-movil]')).toBeVisible({ timeout: 60_000 });
      await expect(page.locator('main h1').first()).toBeAttached();
    }
    expect(escrituras).toEqual([]);
  });
});
