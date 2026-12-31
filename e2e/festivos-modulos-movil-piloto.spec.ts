import { test, expect, type Page } from '@playwright/test';
import { montar, ir, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// Festivos y Módulos en el teléfono (piloto): lo mismo que en el ordenador, con la forma aprobada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', timezoneId: 'Europe/Madrid',
});

const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const dia = (n: number) => { const d = new Date(`${HOY}T12:00:00.000Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const festivo = (n: number, nombre: string, mas: Record<string, unknown> = {}) => ({
  id: null, fecha: dia(n), nombre, ambito: 'nacional', origen: 'oficial', fuente: 'BOE núm. 259, de 28 de octubre', fuenteUrl: 'https://www.boe.es/', estado: null, ...mas,
});
const FESTIVOS = [
  festivo(-20, 'Fiesta ya pasada'), festivo(2, 'Fiesta de prueba'), festivo(7, 'Otra fiesta', { estado: 'cerrado' }),
  festivo(30, 'Virgen del Mar', { id: '7b1c6a3e-4d2f-4a1b-9c3d-5e6f7a8b9c0d', ambito: 'local', origen: 'ia', fuente: 'almeria.es' }),
  festivo(60, 'Día de la comunidad', { ambito: 'autonomico', estado: 'abierto' }), festivo(400, 'Fiesta del año que viene'),
];

const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
async function abrir(page: Page, ruta: string, festivos = FESTIVOS) {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, panelMovil: true })));
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json('studio-1')));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: 'studio-1' })));
  const escrituras: { donde: string; cuerpo: unknown }[] = [];
  let menu = { orden: [], ocultos: [] as string[], activados: [] as string[], menuPosition: 'lateral', home: { orden: [], ocultos: [] } };
  await page.route('**/api/layout**', (r) => {
    if (r.request().method() === 'PUT') { const cuerpo = r.request().postDataJSON(); escrituras.push({ donde: 'layout', cuerpo }); menu = { ...menu, ...cuerpo }; }
    return r.fulfill(json(menu));
  });
  await page.route((u) => u.pathname.startsWith('/api/festivos'), (r) => {
    if (r.request().method() !== 'GET') { escrituras.push({ donde: `${r.request().method()} ${new URL(r.request().url()).pathname}`, cuerpo: r.request().postDataJSON() }); return r.fulfill(json({ quitados: 1 })); }
    if (!r.request().url().includes('/estudio')) return r.fulfill(json({ disponible: true, zona: 'Andalucía', hoy: HOY, propios: false, festivos: [{ fecha: dia(2), nombre: 'Fiesta de prueba', clases: 6, reservas: 21 }] }));
    return r.fulfill(json({ hoy: HOY, localidad: 'Almería', comunidad: 'Andalucía', festivos }));
  });
  await ir(page, ruta);
  return escrituras;
}
async function fotos(page: Page, nombre: string) {
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await retratar(page, `${CAPTURAS}/${nombre}-${ancho}.png`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
}

test('festivos: lista, años, buscar, acciones de cada día y quitar varios', async ({ page }) => {
  const escrituras = await abrir(page, 'festivos');
  const fila = (n: string) => page.getByTestId('festivo-fila').filter({ hasText: n });
  await expect(fila('Fiesta de prueba')).toBeVisible({ timeout: 60_000 });
  await expect(fila('Otra fiesta')).toContainText('Cerrado');
  await expect(fila('Día de la comunidad')).toContainText('Abres');
  await expect(fila('Fiesta ya pasada')).toHaveCount(0);
  await fotos(page, 'festivos');

  await page.getByRole('button', { name: 'Filtrar' }).tap();
  await page.getByLabel('Ocultar pasados').uncheck();
  await page.keyboard.press('Escape');
  await expect(fila('Fiesta ya pasada')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Buscar un festivo' }).fill('virgen');
  await expect(page.getByTestId('festivo-fila')).toHaveCount(1);
  await page.getByRole('button', { name: 'Borrar la búsqueda' }).tap();

  // Un oficial: abrir igualmente, cerrar, verlo en el calendario y su fuente. No se quita.
  await fila('Fiesta de prueba').tap();
  for (const n of [/^Abrimos igualmente/, /^Cerrar ese día/, /^Ver ese día/, /^Ver la fuente/]) await expect(page.getByRole('menuitem', { name: n })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Quitar de la lista' })).toHaveCount(0);
  await retratar(page, `${CAPTURAS}/festivos-dia-390.png`);
  // Cerrar pregunta antes, y sin confirmar no escribe nada.
  await page.getByRole('menuitem', { name: /^Cerrar ese día/ }).tap();
  await expect(page.getByRole('button', { name: 'Sí, cerrar ese día' })).toBeVisible();
  await page.getByRole('button', { name: 'Volver' }).tap();
  expect(escrituras).toEqual([]);

  await page.getByRole('button', { name: 'Seleccionar varias' }).tap();
  await expect(fila('Fiesta de prueba')).toBeDisabled();
  await fila('Virgen del Mar').tap();
  await page.getByRole('toolbar', { name: 'Festivos seleccionados' }).getByRole('button', { name: 'Quitar' }).tap();
  await page.getByRole('button', { name: 'Sí, quitar' }).tap();
  await expect.poll(() => escrituras.length).toBe(1);
});

test('festivos: añadir, comprobar clases, configuración y lista vacía', async ({ page }) => {
  await abrir(page, 'festivos', FESTIVOS.filter(f => f.origen === 'oficial'));
  await expect(page.getByTestId('festivos-faltan-locales')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Añadir festivos' }).tap();
  const anadir = page.getByRole('dialog', { name: 'Añadir festivos' });
  await expect(anadir.getByLabel('Tu localidad')).toHaveValue('Almería');
  await retratar(page, `${CAPTURAS}/festivos-anadir-390.png`);
  await anadir.getByRole('button', { name: 'Cerrar' }).tap();
  await page.getByRole('button', { name: 'Más acciones' }).tap();
  for (const n of [/^Comprobar clases/, /^Buscar los de mi localidad/, 'Añadir uno a mano']) await expect(page.getByRole('menuitem', { name: n })).toBeVisible();
  await page.getByRole('menuitem', { name: /^Comprobar clases/ }).tap();
  await expect(page.getByTestId('festivos-comprobar')).toContainText('Fiesta de prueba');
  await retratar(page, `${CAPTURAS}/festivos-comprobar-390.png`);
  await page.getByRole('dialog', { name: 'Clases en tus festivos' }).getByRole('button', { name: 'Cerrar', exact: true }).tap();
  await page.getByRole('button', { name: 'Más acciones' }).tap();
  await page.getByRole('menuitem', { name: 'Añadir uno a mano' }).tap();
  await expect(anadir.getByRole('heading', { name: 'Añadir un festivo a mano' })).toBeVisible();
  await retratar(page, `${CAPTURAS}/festivos-a-mano-390.png`);
  await anadir.getByRole('button', { name: 'Cerrar' }).tap();
  await page.getByRole('button', { name: 'Festivos', exact: true }).tap();
  await page.getByRole('menuitemradio', { name: 'Configuración' }).tap();
  for (const n of ['Tu localidad', 'Tus clientes recuperan la sesión del bono', 'Cerrar el centro']) await expect(page.getByText(n, { exact: true })).toBeVisible();
  await fotos(page, 'festivos-configuracion');
});

test('módulos: grupos, buscar, abrir, y quitar uno del menú preguntando antes', async ({ page }) => {
  const escrituras = await abrir(page, 'explorar-funciones');
  const modulo = (h: string) => page.locator(`[data-modulo="${h}"]`);
  await expect(modulo('/citas')).toHaveAttribute('data-activo', 'si', { timeout: 60_000 });
  await fotos(page, 'modulos');
  await page.getByRole('radio', { name: /^Negocio/ }).tap();
  await expect(modulo('/citas')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Buscar un módulo' }).fill('citas');
  await expect(modulo('/citas')).toBeVisible();

  await modulo('/citas').getByRole('button').first().tap();
  await expect(page.getByRole('menuitem', { name: 'Abrir' })).toHaveAttribute('href', '/citas');
  await retratar(page, `${CAPTURAS}/modulos-hoja-390.png`);
  await page.keyboard.press('Escape');

  const interruptor = modulo('/citas').getByRole('switch', { name: 'Citas en el menú' });
  await interruptor.tap();
  await expect(page.getByTestId('dialogo-ocultar')).toBeVisible();
  await retratar(page, `${CAPTURAS}/modulos-ocultar-390.png`);
  expect(escrituras).toEqual([]);
  await page.getByTestId('dialogo-ocultar').getByRole('button', { name: /^Ocultar/ }).tap();
  await expect(modulo('/citas')).toHaveAttribute('data-activo', 'no');
  expect(escrituras).toHaveLength(1);
  await interruptor.tap();
  await expect(modulo('/citas')).toHaveAttribute('data-activo', 'si');
});
