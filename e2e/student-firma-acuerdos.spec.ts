import { test, expect, type Page } from '@playwright/test';
import { SLUG, SESION_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// Firma de acuerdos al reservar: el servidor dice `falta-firma`, la app abre la firma, «Firmar» no se activa
// hasta que hay trazo, y solo se cierra cuando el servidor ha aceptado la firma.

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const HASH = 'a'.repeat(64);

async function montar(page: Page, o: { fallaAlFirmar?: boolean } = {}) {
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  (f.studio as Record<string, unknown>).reservaExigirPlan = null;
  (f.sesiones as Record<string, unknown>[])[0].precioPuntual = null;
  f.planesTarifa = [];
  (f.studio as Record<string, unknown>).reservaExigirPlan = false;
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route('**/api/public/reserva', (r) => r.fulfill(json(
    { error: 'Antes de reservar tienes que firmar los acuerdos del estudio.', codigo: 'falta-firma' }, 409)));
  const enviadas: { hash?: string; trazo?: unknown[] }[] = [];
  await page.route('**/api/public/firma-acuerdos**', (r) => {
    if (r.request().method() === 'GET') {
      return r.fulfill(json({ activa: true, modo: 'una_vez', texto: 'Declaro que puedo hacer ejercicio.', hash: HASH, necesita: true }));
    }
    enviadas.push(r.request().postDataJSON());
    return r.fulfill(o.fallaAlFirmar
      ? json({ error: 'No hemos podido registrar tu firma. Inténtalo de nuevo.' }, 500)
      : json({ activa: true, modo: 'una_vez', texto: null, hash: HASH, necesita: false }));
  });
  await page.goto(`/portal/${SLUG}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^Reservar clase$/ }).first().click();
  await page.getByRole('button', { name: /^Confirmar 10:00/ }).click();
  await expect(page.getByTestId('firma-acuerdos')).toBeVisible();
  return enviadas;
}

async function firmarConElDedo(page: Page) {
  const lienzo = page.getByTestId('firma-lienzo');
  await lienzo.scrollIntoViewIfNeeded();
  const c = (await lienzo.boundingBox())!;
  await page.mouse.move(c.x + 30, c.y + 90);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(c.x + 30 + i * 20, c.y + 90 + (i % 2 ? -40 : 30), { steps: 3 });
  await page.mouse.up();
}

test.describe('Student PWA · firma de acuerdos al reservar', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid' });

  test('se abre al reservar, no deja firmar en blanco, se puede borrar y al firmar se cierra', async ({ page }) => {
    const enviadas = await montar(page);
    await expect(page.getByText('Declaro que puedo hacer ejercicio.')).toBeVisible();
    const boton = page.getByRole('button', { name: 'Firmar', exact: true });
    await expect(boton).toBeDisabled();
    await firmarConElDedo(page);
    await expect(boton).toBeEnabled();
    await page.getByRole('button', { name: 'Borrar firma' }).click();
    await expect(boton).toBeDisabled();
    await firmarConElDedo(page);
    await boton.click();
    await expect(page.getByTestId('firma-acuerdos')).toBeHidden();
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0].hash).toBe(HASH);
    expect(enviadas[0].trazo?.length).toBeGreaterThan(0);
  });

  test('si el servidor no la guarda, lo dice y no da la firma por hecha', async ({ page }) => {
    await montar(page, { fallaAlFirmar: true });
    await firmarConElDedo(page);
    await page.getByRole('button', { name: 'Firmar', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'No hemos podido registrar tu firma' })).toBeVisible();
    await expect(page.getByTestId('firma-acuerdos')).toBeVisible();
  });
});
