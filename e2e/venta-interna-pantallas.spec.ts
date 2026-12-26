import { mkdirSync } from 'node:fs';
import { test, expect, type Page, type Route } from '@playwright/test';

// Las tres pantallas con las que se prueba una tarifa sin ponerla a la venta: el aviso al asignar cuando no hay ninguna,
// la asignación de cortesía de una oculta marcada, y los dos interruptores del editor de la tarifa. Móvil y escritorio.

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STUDIO_ROW = { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'cloe@example.com', moneda: 'EUR' };
const SOCIO = { id: 'soc-1', studio_id: STUDIO_ID, nombre: 'Ana', apellidos: 'Gil', email: 'ana@example.com', telefono: null, activo: true, fecha_alta: '2026-01-10T09:00:00+00:00', campos_extra: {} };
const TIPO = { id: 'tc-fuerza', studio_id: STUDIO_ID, nombre: 'Fuerza', color: '#888888', duracion: 50, aforo: 8 };
const OCULTA = {
  id: 'plan-oculta', studio_id: STUDIO_ID, nombre: 'Cuota Fuerza', descripcion: null, precio: 69, tipo: 'MENSUAL', sesiones: null,
  validez_dias: null, limite_semanal: null, limite_mensual: 4, periodicidad_meses: 1, matricula: 0, activo: false, venta_interna: false,
};
const CAPTURAS = 'test-results/capturas-venta-interna';
const TAMANOS = { movil: { width: 375, height: 812 }, escritorio: { width: 1280, height: 900 } };

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function montar(page: Page, planes: unknown[], url: string) {
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, ['sb-example-auth-token', AUTH_UID] as const);
  const altas: Array<Record<string, unknown>> = [];
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/api/layout**', route => json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route => json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/studios**', route => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/socios**', route => json(route, [SOCIO]));
  await page.route('**/rest/v1/tipos_clase**', route => json(route, [TIPO]));
  await page.route('**/rest/v1/planes_tarifa**', route => json(route, planes));
  await page.route('**/rest/v1/plan_tipos_clase**', route => json(route, [{ studio_id: STUDIO_ID, plan_id: OCULTA.id, tipo_clase_id: TIPO.id }]));
  await page.route('**/api/pos/ventas/por-asignar**', route => json(route, { ventas: [] }));
  await page.route('**/api/suscripciones/asignar', route => {
    altas.push(JSON.parse(route.request().postData() ?? '{}'));
    return json(route, { yaHecho: false, reciboCuota: null, reciboMatricula: null, matriculaEximida: false });
  });
  await page.goto(url);
  return altas;
}

const sinDesbordar = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const foto = async (page: Page, nombre: string) => { mkdirSync(CAPTURAS, { recursive: true }); await page.screenshot({ path: `${CAPTURAS}/${nombre}.png` }); };

for (const [tamano, viewport] of Object.entries(TAMANOS)) {
  test.describe(tamano, () => {
    test.use({ viewport });

    test('oculta sin marcar: el panel dice las dos salidas', async ({ page }) => {
      await montar(page, [OCULTA], '/clientas/soc-1');
      await expect(page.getByText('Ana Gil').first()).toBeVisible({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Asignar plan', exact: true }).first().click();
      const dialogo = page.getByRole('dialog');
      await expect(dialogo).toContainText('No tienes tarifas para asignar');
      await expect(dialogo).toContainText('Asignable desde el panel');
      await sinDesbordar(page);
      await foto(page, `${tamano}-1-aviso`);
    });

    test('oculta marcada: se da de cortesía, sin recibo', async ({ page }) => {
      const altas = await montar(page, [{ ...OCULTA, venta_interna: true }], '/clientas/soc-1');
      await expect(page.getByText('Ana Gil').first()).toBeVisible({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Asignar plan', exact: true }).first().click();
      const dialogo = page.getByRole('dialog');
      await dialogo.getByTestId('asignar-cortesia').check();
      await dialogo.getByTestId('motivo-cortesia').fill('Prueba');
      await foto(page, `${tamano}-2-cortesia`);
      await sinDesbordar(page);
      await dialogo.getByRole('button', { name: /Cuota Fuerza/ }).click();
      await expect.poll(() => altas.length).toBe(1);
      expect(altas[0]).toMatchObject({ modo: 'CORTESIA', motivo: 'Prueba', reciboCuota: null, planId: OCULTA.id });
    });

    test('editor de la tarifa: asignable desde el panel y vender solo si caben', async ({ page }) => {
      await montar(page, [OCULTA], '/productos?tab=planes');
      // La lista pinta una versión para escritorio y otra para móvil: se pincha la que se ve.
      await page.getByText('Cuota Fuerza').filter({ visible: true }).first().click({ timeout: 60_000 });
      await expect(page.getByText('Asignable desde el panel')).toBeVisible();
      await expect(page.getByText('Vender solo si caben en el calendario')).toBeVisible();
      await sinDesbordar(page);
      await page.getByText('Asignable desde el panel').scrollIntoViewIfNeeded();
      await foto(page, `${tamano}-3-estado`);
      await page.getByText('Vender solo si caben en el calendario').scrollIntoViewIfNeeded();
      await foto(page, `${tamano}-4-capacidad`);
    });
  });
}
