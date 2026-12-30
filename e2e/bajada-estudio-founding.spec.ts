import { test, expect, type Page, type Route } from '@playwright/test';

// I-079: lo que se ve en «Plan de Tentare» DESPUÉS de que soporte baje un estudio de Estudio a Founding, y quién
// puede verlo. El servidor es simulado: lo que la base guarda tras la bajada y los 403 de las rutas se prueban en
// supabase/tests/bajada-estudio-founding.test.ts.

const STORAGE_KEY = 'sb-example-auth-token';
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const ESTADO = {
  plan: 'BASE', subscriptionStatus: 'active', activo: true, configurado: true, esPropietaria: true,
  bloqueado: false, enPrueba: false, pruebaTermina: null, periodoTermina: '2027-02-15T10:00:00+00:00',
  complementos: { pagaAparte: false, contratados: [] as string[], disponibles: [] as string[] },
};

const FICHA = {
  plan: 'BASE', complementos: [] as string[], intervalo: 'mensual', importePeriodoCents: 2900, moneda: 'eur',
  proximaRenovacion: '2027-02-15T10:00:00.000Z', accesoHasta: null, estado: 'al_dia', estadoTexto: 'Al día',
  esCadena: false, mensajeSinCambios: null,
  metodoPago: { tipo: 'tarjeta', marca: 'visa', ultimos4: '4242', caduca: '08/28' },
  acciones: { actualizarTarjeta: true, cambiarAAnual: true, pasarAEstudio: true, cancelar: true, reactivar: false },
  facturas: [],
};

async function montar(page: Page, estado: unknown, ficha: unknown) {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: 'auth-e2e-duena', email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, STORAGE_KEY);
  const fichas: string[] = [];
  await page.route('**/api/**', (route) => json(route, {}));
  await page.route('**/api/billing/status**', (route) => json(route, estado));
  await page.route('**/api/billing/mi-suscripcion', (route) => { fichas.push(route.request().method()); return json(route, ficha); });
  await page.route('**/rest/v1/**', (route) => json(route, []));
  await page.goto('/suscripcion#tu-plan');
  return fichas;
}

const seccion = (page: Page) => page.getByRole('region', { name: 'Mi suscripción' });

test.describe('Tras bajar de Estudio a Founding', () => {
  test('la propietaria ve Founding al día, con su importe nuevo y sin el aviso de bajar de plan', async ({ page }) => {
    await montar(page, ESTADO, FICHA);
    await expect(seccion(page).getByText('Al día')).toBeVisible({ timeout: 30_000 });
    await expect(seccion(page).getByText(/29,00\s*€/).first()).toBeVisible();
    await expect(page.getByText(/Para bajar de plan/)).toHaveCount(0);
  });

  test('con complementos, solo salen como activos los contratados', async ({ page }) => {
    const complementos = { pagaAparte: true, contratados: ['decisiones', 'ia'], disponibles: ['decisiones', 'sustituciones', 'ia'] };
    await montar(page, { ...ESTADO, complementos }, { ...FICHA, complementos: ['decisiones', 'ia'], importePeriodoCents: 4700 });
    await expect(seccion(page).getByText(/47,00\s*€/).first()).toBeVisible({ timeout: 30_000 });
    const fila = (id: string) => page.locator(`[data-complemento="${id}"]`);
    await expect(fila('decisiones').getByText('Activo')).toBeVisible();
    await expect(fila('ia').getByText('Activo')).toBeVisible();
    await expect(fila('sustituciones').getByRole('button', { name: 'Activar' })).toBeVisible();
  });

  test('con la renovación sin cobrar: «Cobro pendiente» y sin cambio de plan', async ({ page }) => {
    await montar(page, { ...ESTADO, subscriptionStatus: 'past_due' }, {
      ...FICHA, estado: 'impago', estadoTexto: 'Cobro pendiente',
      acciones: { ...FICHA.acciones, cambiarAAnual: false, pasarAEstudio: false },
    });
    await expect(seccion(page).getByText('Cobro pendiente').first()).toBeVisible({ timeout: 30_000 });
    await expect(seccion(page).getByRole('button', { name: 'Pasar a Estudio' })).toHaveCount(0);
  });

  test('quien no es propietaria no ve lo que se paga ni puede gestionarlo', async ({ page }) => {
    const fichas = await montar(page, { ...ESTADO, esPropietaria: false }, FICHA);
    await expect(page.getByText('Solo el propietario puede gestionar la facturación.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Facturas y tarjeta' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Mi suscripción' })).toHaveCount(0);
    expect(fichas).toEqual([]);
  });
});
