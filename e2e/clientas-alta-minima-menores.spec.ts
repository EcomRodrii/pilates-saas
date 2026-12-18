import { test, expect, type Page, type Route } from '@playwright/test';

// ROOM 58 · Alta desde el PANEL (Clientes) con los controles opt-in del estudio, desde la pantalla real. Datos ficticios,
// red simulada (ningún cobro, correo ni IA). Lo que NO prueba: la validación en el panel real ni ninguna aprobación externa.
//  · Por defecto: nombre + apellidos + correo + aceptación bastan (nada cambia para los estudios actuales).
//  · Alta mínima: sin apellidos se puede crear.
//  · Menores activado: no se crea sin confirmar «18 años o más», y el servidor no recibe nada antes de confirmarlo.
const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STUDIO_ROW = { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'cloe@example.com', moneda: 'EUR', nif: 'B00000000' };
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function montar(page: Page, politica: { exigeMayorDeEdad: boolean; altaMinima: boolean }) {
  const escrituras: string[] = [];
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/api/layout**', route => json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route => json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/api/public/politica-alta**', route => json(route, politica));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/rest/v1/studios**', route => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/socios**', route => {
    if (route.request().method() === 'GET') return json(route, []);
    escrituras.push('socios');
    return json(route, []);
  });
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({ access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, ['sb-example-auth-token', AUTH_UID] as const);
  await page.goto('/clientas');
  await page.getByRole('button', { name: /Nuevo cliente|Añadir primer cliente/ }).first().click({ timeout: 30_000 });
  return escrituras;
}
const crear = (page: Page) => page.getByRole('button', { name: /Crear cliente y firmar/ });

async function datosMinimos(page: Page) {
  await page.getByRole('textbox', { name: /^Nombre\s*\*?$/ }).fill('María');
  await page.getByRole('textbox', { name: 'Email' }).fill('maria@example.com');
  await page.getByRole('checkbox').first().check();
  await page.getByPlaceholder(/Nombre completo del cliente/i).fill('María Soler');
}

test('por defecto los apellidos siguen siendo obligatorios', async ({ page }) => {
  await montar(page, { exigeMayorDeEdad: false, altaMinima: false });
  await datosMinimos(page);
  await expect(crear(page)).toBeDisabled();
  await page.getByRole('textbox', { name: 'Apellidos' }).fill('Soler Puig');
  await expect(crear(page)).toBeEnabled();
});

test('alta mínima: nombre y correo bastan, sin apellidos', async ({ page }) => {
  const escrituras = await montar(page, { exigeMayorDeEdad: false, altaMinima: true });
  await datosMinimos(page);
  await expect(crear(page)).toBeEnabled();
  await crear(page).click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 15_000 });
  expect(escrituras).toContain('socios');
});

test('menores activado: no se puede crear sin confirmar 18 años o más y no se escribe nada', async ({ page }) => {
  const escrituras = await montar(page, { exigeMayorDeEdad: true, altaMinima: true });
  await datosMinimos(page);
  await expect(crear(page)).toBeDisabled();
  await expect(page.getByRole('dialog')).toContainText(/18 años/);
  expect(escrituras).toEqual([]);
  await page.getByRole('checkbox', { name: /18 años/i }).check();
  await expect(crear(page)).toBeEnabled();
});
