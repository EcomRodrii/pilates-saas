import { test, expect, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';
import { DEFAULT_THEME } from '../lib/theme-schema';

// ─────────────────────────────────────────────────────────────────────────────
// El móvil de las vistas previas del panel es un iPhone 17 (pantalla de 402 × 874 puntos, Dynamic Island, barra de
// estado, indicador de inicio), con la app real dentro. Se mide la forma, no el pixel.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 1440, height: 950 } });
test.describe.configure({ timeout: 150_000 });

const STUDIO_ID = 'studio-test';
const json = (r: Route, b: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

test('«Apariencia de tu app»: la app real va dentro del iPhone, a 402 × 874, con el margen de la isla', async ({ page }) => {
  await montar(page);
  await page.route('**/rest/v1/studios**', (r) => json(r, {
    id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: 'auth-e2e-duena',
    plan: 'ESTUDIO', subscription_status: 'active', moneda: 'EUR', iva_por_defecto: 21,
  }));
  await page.route((u) => u.pathname === '/api/theme', (r) => json(r, { ...DEFAULT_THEME, primary: '#666DCC' }));
  await ir(page, 'configuracion/apariencia');
  await expect(page.getByRole('combobox', { name: 'Página que editas' })).toHaveValue('app', { timeout: 90_000 });

  const marco = page.getByTestId('iphone-pantalla').first();
  await expect(marco.getByTestId('iphone-isla')).toBeVisible();
  await expect(marco.getByTestId('iphone-estado')).toContainText('9:41');
  await expect(marco.getByTestId('iphone-indicador')).toBeVisible();
  // La pantalla es la de un iPhone 17 (402 × 874) y la isla, 126 × 37 puntos: a la misma escala.
  const p = (await marco.boundingBox())!;
  const isla = (await marco.getByTestId('iphone-isla').boundingBox())!;
  expect(p.width / p.height).toBeCloseTo(402 / 874, 2);
  expect(isla.width / p.width).toBeCloseTo(126 / 402, 2);
  expect(isla.height / p.width).toBeCloseTo(37 / 402, 2);
  expect(isla.x + isla.width / 2).toBeCloseTo(p.x + p.width / 2, 0);
  const iframe = page.locator('iframe[title="Vista previa de la app de tus clientes"]');
  const medida = await iframe.evaluate((el) => ({ w: (el as HTMLIFrameElement).offsetWidth, h: (el as HTMLIFrameElement).offsetHeight }));
  expect(medida).toEqual({ w: 402, h: 874 });

  // La app lee el margen de un iPhone de `--safe-top`: sin él, su cabecera quedaría bajo la isla.
  const app = page.frameLocator('iframe[title="Vista previa de la app de tus clientes"]').locator('.student-app').first();
  await app.waitFor({ timeout: 90_000 });
  await expect.poll(() => app.evaluate((el) => getComputedStyle(el).getPropertyValue('--safe-top').trim())).toBe('62px');
  await expect.poll(() => app.evaluate((el) => getComputedStyle(el).getPropertyValue('--safe-bottom').trim())).toBe('34px');
});
