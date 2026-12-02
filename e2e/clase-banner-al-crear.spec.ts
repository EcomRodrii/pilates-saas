import { test, expect, type Page, type Route } from '@playwright/test';

// El banner propio se puede subir YA AL CREAR la clase, y se pide de 1600 × 900 px (16:9).

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';

const STUDIO_ROW = {
  id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen',
  owner_auth_user_id: AUTH_UID, email: 'carmen@example.com', moneda: 'EUR',
};

const TIPO = {
  id: 'tc-1', studio_id: STUDIO_ID, nombre: 'Mat + Circuito', color: '#E8D5C2',
  duracion_minutos: 50, descripcion: null, nivel: 'MEDIO',
  foto_url: null, logo_url: null,
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function abrirNuevaClase(page: Page) {
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: uid, email: 'carmen@example.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);

  await page.route('**/auth/v1/**', route => json(route, {
    access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
    expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
    user: { id: AUTH_UID, email: 'carmen@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }));
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/api/layout**', route =>
    json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route =>
    json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/rest/v1/studios**', route => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/tipos_clase**', route => json(route, [TIPO]));

  await page.goto('/configuracion?tab=clases&abrir=tipos-de-clase');
  await page.getByRole('button', { name: 'Nuevo tipo de clase' }).first().click({ timeout: 30_000 });
  await expect(page.getByText('Así la verá tu cliente')).toBeVisible({ timeout: 15_000 });
}


async function png(page: Page, ancho: number, alto: number) {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d')!; x.fillStyle = '#7FB2E5'; x.fillRect(0, 0, w, h);
    return c.toDataURL('image/png').split(',')[1];
  }, [ancho, alto]);
  return { name: `banner-${ancho}x${alto}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

test('al crear se pide el tamaño y una imagen que no lo cumple se rechaza diciendo cuánto mide', async ({ page }) => {
  await abrirNuevaClase(page);
  await expect(page.getByText(/tiene que medir 1600 × 900 px/i)).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles(await png(page, 800, 800));
  await expect(page.getByRole('alert').filter({ hasText: '800 × 800 px' })).toBeVisible();
});

test('una imagen de 1600 × 900 se acepta, se ve en la vista previa y se sube al crear la clase', async ({ page }) => {
  let subidas = 0;
  await page.route('**/storage/v1/object/**', route => { subidas++; return json(route, { Key: 'comunidad-media/clase-x' }); });
  await abrirNuevaClase(page);
  await page.getByRole('textbox', { name: 'Nombre de la clase' }).fill('Reformer Avanzado');
  await page.locator('input[type=file]').first().setInputFiles(await png(page, 1600, 900));
  await expect(page.getByRole('button', { name: 'Cambiar banner' })).toBeVisible();
  await page.getByRole('button', { name: 'Crear tipo de clase' }).click();
  await expect.poll(() => subidas, { timeout: 15_000 }).toBeGreaterThan(0);
});
