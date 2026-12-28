import { test, expect } from '@playwright/test';
import { SLUG, SOCIO_ID, sembrarSociaLista } from './socia-lista';

// Un fallo pasajero al confirmar quién es (sin red, 429, 5xx) no es un cierre de sesión: la app espera, no manda a
// entrar ni enseña nada, y sigue sola cuando el servidor contesta.
test('con la sesión guardada y el perfil sin respuesta se espera, y al volver entra sin re-login', async ({ page }) => {
  test.setTimeout(120_000);
  await sembrarSociaLista(page);
  let caido = true;
  await page.route((u) => u.pathname === '/api/public/session', (r) => (caido
    ? r.abort('internetdisconnected')
    : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) })));

  await page.goto(`/portal/${SLUG}/bonos`, { waitUntil: 'domcontentloaded' });
  const aviso = page.getByText('Sin conexión. Entrarás en cuanto vuelva.');
  await expect(aviso).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/bonos$`));
  await expect(page.getByText('Mis membresías')).toHaveCount(0);

  caido = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Mis membresías')).toBeVisible({ timeout: 30_000 });
  await expect(aviso).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/bonos$`));
});
