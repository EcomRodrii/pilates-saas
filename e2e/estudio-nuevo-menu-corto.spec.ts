import { test, expect, type Page, type Route } from '@playwright/test';
import { STUDIO_ROW, montar, ir } from './panel-sembrado';
import { MENU_INICIAL_DESDE, ocultosDeInicio } from '../lib/modulos/menu-inicial';

// ─────────────────────────────────────────────────────────────────────────────
// Un estudio nuevo empieza con el menú corto (lib/modulos/menu-inicial.ts): lo justo
// para abrir, y lo demás espera en Módulos, que dice cuándo merece la pena cada cosa.
// Al abrir una de esas pantallas se puede añadir al menú desde ahí. A un estudio
// creado antes no le cambia nada. Cada guardado, con su contador.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 120_000 });

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

const NUEVO = { creado_en: MENU_INICIAL_DESDE, cadena_id: null };
const DE_SIEMPRE = { creado_en: '2026-03-01T10:00:00Z', cadena_id: null };
const ESPERAN = ['Citas', 'Informes', 'Rendimiento', 'Festivos', 'Apps e integraciones'];
const DE_ENTRADA = ['Inicio', 'Calendario', 'Clientes', 'Mensajería', 'Equipo', 'Cobros', 'Membresías', 'Traer mis datos', 'Configuración', 'Módulos'];

async function abrir(page: Page, ruta: string, estudio: { creado_en: string; cadena_id: null }, o: { retener?: Promise<void>; putFalla?: boolean } = {}) {
  await montar(page);
  const fila = { ...STUDIO_ROW, ...estudio };
  await page.route('**/rest/v1/studios**', (r) => json(r, fila));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, {
    filtrosClientas: false, importarPegando: false, invitarWhatsApp: false, horarioDesdeImagen: false,
    nivelesConRitmo: false, tarjetaClase: false, panelNuevo: true, shellNuevo: true,
  }));
  // Lo que contesta el servidor: sin nada guardado, el menú de partida de ESTE estudio.
  let guardado = { ocultos: ocultosDeInicio({ creadoEn: estudio.creado_en, cadenaId: null }), activados: [] as string[] };
  const cuenta = { puts: [] as Record<string, unknown>[] };
  await page.route('**/api/layout**', async (r) => {
    if (r.request().method() === 'PUT') {
      const cuerpo = r.request().postDataJSON() as Partial<typeof guardado>;
      cuenta.puts.push(cuerpo);
      if (o.putFalla) return json(r, { error: 'no' }, 500);
      guardado = { ...guardado, ...cuerpo };
    } else await o.retener;
    return json(r, { orden: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] }, ...guardado });
  });
  await ir(page, ruta);
  return cuenta;
}

// `.first()`: la entrada abierta despliega sus pestañas, y las de Informes repiten nombres del menú («Clientes»).
const enElMenu = (page: Page, nombre: string) => page.locator('aside').getByRole('link', { name: nombre, exact: true }).first();
const tira = (page: Page) => page.getByTestId('anadir-al-menu');

test('estudio nuevo: el menú trae lo justo, y Módulos dice cuándo añadir lo demás', async ({ page }) => {
  await abrir(page, 'explorar-funciones', NUEVO);
  for (const nombre of DE_ENTRADA) await expect(enElMenu(page, nombre)).toBeVisible({ timeout: 30_000 });
  for (const nombre of ESPERAN) await expect(enElMenu(page, nombre)).toHaveCount(0);
  await expect(page.locator('[data-modulo="/citas"]')).toContainText('Añádelo cuando des clases particulares');
  await expect(page.locator('[data-modulo="/calendario"]')).not.toContainText('Añádelo');
});

test('mientras llega su menú se pinta ya el corto: no encoge a la vista', async ({ page }) => {
  let soltar = () => {};
  await abrir(page, 'clientas', NUEVO, { retener: new Promise<void>((ok) => { soltar = ok; }) });
  await expect(enElMenu(page, 'Clientes')).toBeVisible({ timeout: 30_000 });
  await expect(enElMenu(page, 'Citas')).toHaveCount(0);
  soltar();
  await expect(enElMenu(page, 'Citas')).toHaveCount(0);
});

test('al abrir Informes se ofrece añadirlo; al añadirlo sale en el menú sin recargar', async ({ page }) => {
  const cuenta = await abrir(page, 'informes', NUEVO);
  await expect(tira(page)).toContainText('«Informes» no está en tu menú.', { timeout: 30_000 });
  await tira(page).getByRole('button', { name: 'Añadir a mi menú' }).click();
  await expect(tira(page)).toContainText('«Informes» ya está en tu menú.');
  await expect(enElMenu(page, 'Informes')).toBeVisible();
  // Solo ese: los otros siguen esperando.
  await expect(enElMenu(page, 'Citas')).toHaveCount(0);
  expect(cuenta.puts).toHaveLength(1);
  expect(cuenta.puts[0].ocultos).toEqual(['/citas', '/rendimiento', '/festivos', '/apps']);
});

test('si no se guarda, lo dice y no canta que está en el menú', async ({ page }) => {
  const cuenta = await abrir(page, 'informes', NUEVO, { putFalla: true });
  await tira(page).getByRole('button', { name: 'Añadir a mi menú' }).click({ timeout: 30_000 });
  await expect(tira(page).getByRole('alert')).toBeVisible();
  await expect(tira(page)).toContainText('no está en tu menú');
  await expect(enElMenu(page, 'Informes')).toHaveCount(0);
  expect(cuenta.puts).toHaveLength(1);
});

test('a un estudio de siempre no le cambia nada', async ({ page }) => {
  await abrir(page, 'informes', DE_SIEMPRE);
  for (const nombre of [...DE_ENTRADA, ...ESPERAN]) await expect(enElMenu(page, nombre)).toBeVisible({ timeout: 30_000 });
  await expect(tira(page)).toHaveCount(0);
});
