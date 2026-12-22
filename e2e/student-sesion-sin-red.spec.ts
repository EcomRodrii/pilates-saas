import { test, expect, type Page } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';

// «Salgo de la app y al volver tengo que entrar otra vez». Con el token caducado (más de una hora fuera) y sin poder
// renovarlo —la red del móvil aún dormida, o un 5xx— `getSession()` da null aunque la sesión siga guardada. Eso no es
// haber cerrado sesión: no se manda a entrar, y al volver la red se recupera sola. Una revocación real sí echa.

const USUARIO = {
  id: 'auth-e2e', email: 'socia-e2e@test.com', aud: 'authenticated', role: 'authenticated',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function conSesionCaducada(page: Page) {
  await sembrarSociaCompleta(page, { sinReloj: true });
  await page.addInitScript((user) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-caducado', refresh_token: 'e2e-fake-refresh', expires_at: 1000, expires_in: 3600, token_type: 'bearer', user,
    }));
  }, USUARIO);
}

const guardada = (page: Page) => page.evaluate(() => localStorage.getItem('sb-portal-auth'));

test('sin red al volver: ni pide el correo ni borra la sesión, y entra sola cuando vuelve', async ({ page }) => {
  test.setTimeout(180_000); // auth-js reintenta ~30 s antes de rendirse
  await conSesionCaducada(page);
  let hayRed = false;
  await page.route('**/auth/v1/token*', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS });
    if (!hayRed) return r.abort('internetdisconnected');
    return r.fulfill({
      status: 200, headers: CORS, contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'e2e-renovado', refresh_token: 'e2e-refresh-2', expires_in: 3600, expires_at: 4102444800, token_type: 'bearer', user: USUARIO,
      }),
    });
  });

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page.getByText('Sin conexión. Entrarás en cuanto vuelva.')).toBeVisible({ timeout: 90_000 });
  expect(page.url()).not.toContain('/acceso');
  expect(await guardada(page)).toContain('e2e-fake-refresh');

  hayRed = true;
  await expect(page.getByText('Sin conexión. Entrarás en cuanto vuelva.')).toBeHidden({ timeout: 60_000 });
  expect(page.url()).toContain(`/portal/${SLUG}/perfil`);
  expect(await guardada(page)).toContain('e2e-renovado');
});

test('sesión revocada de verdad: se borra y manda a entrar', async ({ page }) => {
  await conSesionCaducada(page);
  await page.route('**/auth/v1/token*', (r) => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 200, headers: CORS })
    : r.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: JSON.stringify({ code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }) }));

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page).toHaveURL(/\/acceso\/login/, { timeout: 60_000 });
});
