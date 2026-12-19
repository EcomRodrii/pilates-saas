import { test, expect } from '@playwright/test';
import { SLUG, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// Seguir desde la app del estudio (diseño nuevo). Con CAPTURAS=<carpeta> guarda la pantalla. Datos inventados.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('la cabecera del estudio enseña los seguidores, y seguir y dejar de seguir mueven la cifra', async ({ page }) => {
  await sembrarSociaLista(page);
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@example.com' })));
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(fixtureSociaLista())));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [] })));
  const escrituras: string[] = [];
  await page.route((u) => u.pathname === '/api/app/seguir', (r) => {
    const m = r.request().method();
    if (m === 'GET') return r.fulfill(json({ slugs: [], seguidores: 127 }));
    escrituras.push(m);
    return r.fulfill(json(m === 'PUT' ? { siguiendo: true, seguidores: 128 } : { siguiendo: false, seguidores: 127 }));
  });

  await page.goto(`/portal/${SLUG}`);
  await page.getByRole('button', { name: /^Más opciones/ }).click({ timeout: 60_000 });
  await expect(page.getByText('127 seguidores')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Seguir' }).click();
  await expect(page.getByText('128 seguidores')).toBeVisible();
  if (process.env.CAPTURAS) {
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.CAPTURAS}/seguir-app-estudio.png` });
  }
  await page.getByRole('button', { name: 'Siguiendo' }).click();
  await expect(page.getByText('127 seguidores')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartir el estudio' })).toBeVisible();
  expect(escrituras).toEqual(['PUT', 'DELETE']);
});
