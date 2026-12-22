import { test, expect, type Page } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// Dos cuentas inventadas en el mismo dispositivo, y el recorrido de Perfil con foto y marco.
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
test.describe.configure({ timeout: 180_000 });

const EVIDENCIA = 'test-results/seo-evidencia/clientes';
const foto = (page: Page, nombre: string) => page.screenshot({ path: `${EVIDENCIA}/${nombre}.png` });

const ranking = (nombre: string) => ({
  activo: true, apuntada: true, participantes: 6, minimo: 5, completaron: null,
  reto: { mes: '2026-12', semanas: 1, meta: 4, siguiente: 'ahora' },
  filas: [{ puesto: 1, semanas: 3, nombre, yo: false, adorno: null }],
});

/** Otra persona entra en este dispositivo: se guarda su sesión y se avisa como lo hace otra pestaña. */
const entra = (page: Page, id: string) => page.evaluate((id) => {
  const session = {
    access_token: `token-${id}`, refresh_token: `r-${id}`, expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
    user: { id, email: `${id}@example.com`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  };
  localStorage.setItem('sb-portal-auth', JSON.stringify(session));
  new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_IN', session });
}, id);

test('una respuesta que llega tarde de la cuenta anterior no se pinta', async ({ page }) => {
  await sembrarSociaCompleta(page);
  let soltar = () => {};
  const retenida = new Promise<void>((r) => { soltar = r; });
  let pedidasDeAda = 0;
  await page.route('**/api/public/ranking*', async (r) => {
    const deBea = (await r.request().headerValue('authorization')) === 'Bearer token-bea';
    if (!deBea) { pedidasDeAda++; await retenida; }
    await r.fulfill({ json: ranking(deBea ? 'Bea P.' : 'Ada F.') });
  });
  await page.goto(`/portal/${SLUG}/perfil/ranking/clasificacion`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => pedidasDeAda, { timeout: 60_000 }).toBeGreaterThan(0);
  await entra(page, 'bea');
  await expect(page.getByText('Bea P.')).toBeVisible({ timeout: 60_000 });
  const respuesta = page.waitForResponse((r) => r.url().includes('/api/public/ranking') && r.request().headers().authorization !== 'Bearer token-bea');
  soltar();
  await respuesta;
  await expect(page.getByText('Ada F.')).toHaveCount(0);
  await expect(page.getByText('Bea P.')).toBeVisible();
});

for (const estado of [401, 403]) {
  test(`un ${estado} vacía lo que se veía: no se conserva como si fuera un fallo de red`, async ({ page }) => {
    await sembrarSociaCompleta(page);
    let permitido = true;
    await page.route('**/api/public/ranking*', (r) => r.fulfill(permitido ? { json: ranking('Ada F.') } : { status: estado, json: { error: 'no' } }));
    await page.goto(`/portal/${SLUG}/perfil/ranking/clasificacion`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Ada F.')).toBeVisible({ timeout: 60_000 });
    permitido = false;
    await page.locator('a', { hasText: 'Volver al reto' }).click();
    await expect(page).toHaveURL(/\/perfil\/ranking$/, { timeout: 60_000 });
    await page.goBack();
    await expect(page).toHaveURL(/clasificacion$/, { timeout: 60_000 });
    await expect(page.getByText('Ada F.')).toHaveCount(0, { timeout: 60_000 });
  });
}

test('recorrido de Perfil: la foto se firma una vez y no vuelve a las iniciales', async ({ page }) => {
  await sembrarSociaCompleta(page, { ajustar: (f) => { (f.socia as { socio: Record<string, unknown> }).socio.fotoUrl = 'socias/ficticia.webp'; } });
  await page.route('**/api/public/perfil-global*', (r) => r.fulfill({ json: { nivel: 31, xp: 3100, xpSiguiente: 3200, pct: 0.4, color: null, marco: 'gold', titulo: null, premio: null, retos: [], visible: true } }));
  let firmas = 0;
  await page.route('**/api/foto/signed-url*', (r) => { firmas++; return r.fulfill({ json: { url: '/marcos/gold.webp', expiresIn: 3600 } }); });

  const base = `/portal/${SLUG}`;
  await page.goto(`${base}/perfil`, { waitUntil: 'domcontentloaded' });
  const cara = page.getByTestId('perfil-nuevo').getByTestId('avatar-socia');
  await expect(cara).toHaveCSS('background-image', /gold\.webp/, { timeout: 60_000 });
  await foto(page, '00-perfil');

  // A la clasificación se entra desde el reto: su fila en Perfil solo existe con Amigas activo.
  const paradas = ['/perfil/identidad', '/amigas/mi-perfil', '/perfil/trayectoria', '/perfil/ranking'];
  for (const [i, ruta] of paradas.entries()) {
    await page.locator(`a[href="${base}${ruta}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`${ruta}$`), { timeout: 60_000 });
    await page.waitForLoadState('networkidle');
    await foto(page, `${String(i + 1).padStart(2, '0')}-${ruta.split('/').pop()}`);
    if (ruta === '/perfil/ranking') {
      await page.locator(`a[href="${base}/perfil/ranking/clasificacion"]`).first().click();
      await expect(page).toHaveURL(/clasificacion$/, { timeout: 60_000 });
      await page.waitForLoadState('networkidle');
      await foto(page, '05-clasificacion');
      await page.goBack();
      await expect(page).toHaveURL(/\/perfil\/ranking$/, { timeout: 60_000 });
    }
    await page.goBack();
    await cara.waitFor({ timeout: 60_000 });
    // Sin reintentos a propósito: al volver ya tiene que estar puesta.
    expect(await cara.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('gold.webp');
  }
  expect(firmas).toBe(1);
});
