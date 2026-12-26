import { test, expect, type Page } from '@playwright/test';
import { AHORA, SESION_ID, SLUG, SOCIO_ID, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// El estudio marca «Vino» desde una hora ANTES de empezar. Hasta que la clase termina sigue siendo la suya: la ve en
// Inicio y en Mis clases, y ni la app ni la web de reservas se la vuelven a ofrecer. Tampoco se le pide el QR (ya está
// dentro) ni se le deja cancelar.

const RESERVA_ID = 'res-vino';

async function conVino(page: Page) {
  await sembrarSociaLista(page);
  // La clase del andamiaje es a las 10:00: con el reloj a las 09:20 la lista ya está abierta y la clase no ha empezado.
  await page.clock.setSystemTime(new Date(AHORA.replace('T08:00', 'T09:20')));
  const f = fixtureSociaLista();
  (f.socia.reservas as unknown[]).push({
    id: RESERVA_ID, studioId: STUDIO_ID, sesionId: SESION_ID, socioId: SOCIO_ID, estado: 'ASISTIDA', spotId: null,
    posicionEspera: null, creadoEn: '2026-08-01T00:00:00Z',
  });
  (f.aforoReservas as unknown[]).push({ id: RESERVA_ID, sesion_id: SESION_ID, estado: 'ASISTIDA', spot_id: null });
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) }));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) }));
}

test.describe.configure({ timeout: 150_000 });

test('app: con «Vino» puesto antes de empezar, la clase sigue en Inicio y en Mis clases', async ({ page }) => {
  await conVino(page);
  await page.goto(`/portal/${SLUG}`);
  const proxima = page.getByRole('region', { name: 'Tu próxima clase' });
  await expect(proxima).toContainText('Reformer', { timeout: 60_000 });
  await expect(page.getByText('Ten a mano tu QR de acceso.')).toHaveCount(0);

  await page.goto(`/portal/${SLUG}/mis-reservas`);
  await expect(page.getByRole('tab', { name: 'Próximas' })).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 });
  await expect(page.getByText('Has venido ✓').first()).toBeVisible();

  await page.goto(`/portal/${SLUG}/mis-reservas/${RESERVA_ID}`);
  await expect(page.getByText('Has venido ✓').first()).toBeVisible({ timeout: 60_000 });
  // Aún no ha terminado: ni valorarla ni cancelarla.
  await expect(page.getByTestId('valorar-clase')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /cancelar/i })).toHaveCount(0);
});

test('web de reservas: su clase sale como reservada y no se puede cancelar', async ({ page }) => {
  await conVino(page);
  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.locator('#horario').waitFor({ timeout: 150_000 });
  await page.getByRole('button', { name: /Reformer a las/ }).first().click();
  await expect(page.getByText('Tu estudio ya ha anotado que has venido.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^(Reservar|Cancelar reserva)/ })).toHaveCount(0);
});
