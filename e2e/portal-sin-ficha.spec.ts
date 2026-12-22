import { test, expect, type Page } from '@playwright/test';
import { SLUG, montarPortal } from './portal-mock';

// La cuenta es una para todo Tentare: quien ya tenía sesión (de otro estudio, o
// del panel) entraba en la app de un estudio donde no tiene ficha, con un «Hola»
// vacío y el perfil diciendo que era cliente. Ahora se le pide el alta.

async function montar(page: Page, estadoSesion: number) {
  await montarPortal(page, { conSesion: true, sinSocia: true });
  let intentos = 0;
  await page.route('**/api/public/session**', (r) => {
    intentos++;
    return r.fulfill({ status: estadoSesion, contentType: 'application/json', body: '{"error":"x"}' });
  });
  await page.route('**/api/portal/instructora/sesion', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  return () => intentos;
}

test('con sesión y sin ficha en el estudio, le pide sus datos y le deja cambiar de correo', async ({ page }) => {
  const intentos = await montar(page, 404);
  // Inicio se puede mirar sin ficha (`abiertaSinFicha`); el Perfil no.
  await page.goto(`/portal/${SLUG}/perfil`);

  await expect(page).toHaveURL(/\/acceso\/registro\?firma=1/, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Usar otro correo' })).toBeVisible({ timeout: 30_000 });
  expect(intentos()).toBeGreaterThan(0);
});

test('si el servidor falla, NO la manda a darse de alta', async ({ page }) => {
  const intentos = await montar(page, 500);
  await page.goto(`/portal/${SLUG}/perfil`);

  await expect.poll(intentos, { timeout: 60_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(3_000);
  await expect(page).not.toHaveURL(/\/acceso\//);
});

test('app nueva: Bonos se mira sin ficha, sin pasar por «Tus datos»', async ({ page }) => {
  const intentos = await montar(page, 404);
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.goto(`/portal/${SLUG}/bonos`);

  await expect.poll(intentos, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.locator('main')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(4_000);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/bonos$`));
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/bonos-sin-ficha.png` });
});
