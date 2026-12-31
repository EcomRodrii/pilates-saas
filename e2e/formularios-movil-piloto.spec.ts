import { test, expect, type Page, type Locator } from '@playwright/test';
import { montar, ir, STUDIO_ID, STUDIO_ROW, EQUIPO } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// Los formularios en el teléfono (piloto): «Guardar» en gris mientras no cambia nada y negro al cambiar, y ningún campo
// fuera de su tarjeta. Abrir y teclear no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';
const GRIS = 'rgb(18, 18, 18)';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

const enDias = (n: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const SERIE = [1, 8, 15].map((d, i) => ({
  id: `s-${i}`, studio_id: STUDIO_ID, tipo_clase_id: 'tc-reformer', sala_id: 'sala-1', instructor_id: 'ins-marta', inicio: enDias(d, 10), fin: enDias(d, 11),
  aforo_maximo: 8, cancelada: false, notas: null, google_event_id: null, serie_id: 'serie-1', precio_puntual: null,
}));

async function abrir(page: Page, ruta: string) {
  await montar(page);
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  const escrituras: string[] = [];
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json('studio-1')));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: 'studio-1' })));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true, panelMovil: true })));
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO)));
  await page.route('**/rest/v1/sesiones**', (r) => r.fulfill(json(SERIE)));
  await page.route((u) => u.pathname === '/api/documentos-socio', (r) => r.fulfill(json({ documentos: [] })));
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos', (r) => r.fulfill(json({ acuerdos: [] })));
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/rest\/v1\/(socios|sesiones|series|reservas|recibos|notas)/.test(r.url())) escrituras.push(`${r.method()} ${r.url()}`);
  });
  await ir(page, ruta);
  return escrituras;
}

const fondo = (b: Locator) => b.evaluate((e) => getComputedStyle(e).backgroundColor);
/** Los campos que asoman por la derecha de la tarjeta o la hoja que los contiene. */
const fuera = (zona: Locator) => zona.evaluate((z) => [...z.querySelectorAll('input, select, textarea')].filter((c) => {
  const r = c.getBoundingClientRect();
  const caja = c.closest('.border.rounded-2xl') ?? z;
  return r.width > 0 && r.right > caja.getBoundingClientRect().right + 0.5;
}).map((c) => c.outerHTML.slice(0, 80)));

test('editar una clase de una serie: «Guardar solo esta» cambia de gris a negro y nada se sale', async ({ page }) => {
  const escrituras = await abrir(page, 'calendario?sesion=s-0&completo=1');
  const ficha = page.getByRole('dialog', { name: /^Clase: / });
  await expect(ficha).toBeVisible({ timeout: 60_000 });
  await ficha.getByRole('button', { name: 'Más acciones de la clase' }).tap();
  await page.getByRole('menuitem', { name: /^Editar esta clase/ }).tap();
  const guardar = page.getByRole('button', { name: 'Guardar solo esta clase' });
  await expect(guardar).toBeVisible();
  await expect(guardar).toHaveAttribute('data-sin-cambios', 'true');
  expect(await fondo(guardar)).not.toBe(GRIS);
  expect(await fuera(page.locator('.mv-formulario'))).toEqual([]);
  await retratar(page, `${CAPTURAS}/form-clase-sin-cambios-390.png`);
  await page.getByLabel('Aforo máximo').fill('9');
  await expect(guardar).not.toHaveAttribute('data-sin-cambios', 'true');
  await expect.poll(() => fondo(guardar)).toBe(GRIS);
  await retratar(page, `${CAPTURAS}/form-clase-cambiada-390.png`);
  expect(escrituras).toEqual([]);
});

test('editar un cliente y apuntar un contacto: el botón avisa del cambio y el pie queda a la vista', async ({ page }) => {
  const escrituras = await abrir(page, 'clientas/soc-1?completo=1');
  await page.getByRole('button', { name: 'Más acciones' }).tap({ timeout: 60_000 });
  await page.getByRole('menuitem', { name: 'Editar sus datos' }).tap();
  const guardar = page.getByRole('button', { name: 'Guardar cambios' });
  await expect(guardar).toHaveAttribute('data-sin-cambios', 'true');
  await retratar(page, `${CAPTURAS}/form-cliente-sin-cambios-390.png`);
  await page.getByLabel(/^Teléfono/i).fill('699000999');
  await expect.poll(() => fondo(guardar)).toBe(GRIS);
  await retratar(page, `${CAPTURAS}/form-cliente-cambiado-390.png`);
  await page.getByRole('button', { name: 'Cancelar' }).tap();

  await page.getByRole('button', { name: 'Más acciones' }).tap();
  await page.getByRole('menuitem', { name: 'Apuntar un contacto' }).tap();
  await expect(page.getByRole('button', { name: 'Apuntarlo' })).toBeInViewport();
  await retratar(page, `${CAPTURAS}/form-contacto-390.png`);
  expect(escrituras).toEqual([]);
});
