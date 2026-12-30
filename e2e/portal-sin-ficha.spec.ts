import { test, expect, type Page } from '@playwright/test';
import { SLUG, montarPortal } from './portal-mock';

// La cuenta es una para todo Tentare: quien ya tenía sesión (de otro estudio, o
// del panel) entraba en la app de un estudio donde no tiene ficha, con un «Hola»
// vacío y el perfil diciendo que era cliente. Ahora se le pide el alta.

// Con el service worker al mando, WebKit saca las peticiones de `page.route` y van al servidor de verdad.
test.use({ serviceWorkers: 'block' });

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

test('de Comunidad a «Tus datos» con el servidor lento: una sola espera, sin marco antiguo ni app del estudio', async ({ page }) => {
  // Un móvil bajo: ahí el formulario ocupa toda la pantalla y el nombre no puede moverse ni un punto.
  await page.setViewportSize({ width: 375, height: 640 });
  await montar(page, 404);
  await page.route('**/api/public/session**', async (r) => {
    await new Promise((fin) => setTimeout(fin, 1_500));
    await r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"x"}' });
  });
  // Todo lo que llegue a pintarse, no solo el final.
  await page.addInitScript(() => {
    const vistas = new Set<string>();
    // Dónde cae el nombre del estudio en cada estado: de la espera a «Tus datos» no puede saltar.
    const alturas: number[] = [];
    (window as unknown as { __alturas: number[] }).__alturas = alturas;
    (window as unknown as { __vistas: Set<string> }).__vistas = vistas;
    const visible = (sel: string) => [...document.querySelectorAll(sel)].some((e) => getComputedStyle(e).display !== 'none');
    new MutationObserver(() => {
      if (document.querySelector('.st-entrada-titular')) vistas.add('pantalla de pedir el correo');
      if (visible('.shell .page')) vistas.add('app del estudio');
      if (/Entrando en|preparando tu cuenta/.test(document.body?.innerText ?? '')) vistas.add('«Entrando en…»');
      if (document.querySelector('.st-entrada [role="status"]')) vistas.add('espera');
      // Solo lo que de verdad se pinta: el HTML que llega a trozos está oculto y mide 0.
      const nombre = [...document.querySelectorAll('.st-entrada-marca h1')].find((e) => e.getClientRects().length > 0);
      if (nombre) alturas.push(Math.round(nombre.getBoundingClientRect().top + window.scrollY));
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });

  await page.goto(`/portal/${SLUG}/comunidad`);
  await expect(page.getByRole('button', { name: 'Usar otro correo' })).toBeVisible({ timeout: 60_000 });

  const vistas = await page.evaluate(() => [...(window as unknown as { __vistas: Set<string> }).__vistas]);
  expect(vistas).toEqual(['espera']);
  const alturas = await page.evaluate(() => (window as unknown as { __alturas: number[] }).__alturas);
  expect(alturas.length).toBeGreaterThan(1);
  expect(Math.max(...alturas) - Math.min(...alturas), `alturas vistas: ${[...new Set(alturas)].join(', ')}`).toBeLessThanOrEqual(2);
});
