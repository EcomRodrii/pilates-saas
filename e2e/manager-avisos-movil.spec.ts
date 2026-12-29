import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE, retratar } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// El registro de avisos abierto desde Manager en el teléfono: filtros en una fila, la lista a la vista, y un fallo al
// cargar no se cuenta como «no se ha enviado nada». Con datos inventados; no se envía ningún aviso.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 180_000 });

const aviso = (id: string, title: string, status: string, error: string | null = null) => ({
  id, recipientRole: 'SOCIA', recipientName: 'Ana Prueba', eventType: 'x', category: 'RESERVAS', priority: 'MEDIA', title, body: 'Cuerpo del aviso',
  createdAt: '2026-01-10T10:00:00Z', readAt: null, deliveries: [{ channel: 'EMAIL', status, error }],
});

async function abrir(page: Page, responder: (n: number) => { estado: number; items: unknown[] }) {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  const envios: unknown[] = [];
  let lecturas = 0;
  await page.route((u) => u.pathname === '/api/notifications/admin', (r) => {
    if (r.request().method() === 'POST') { envios.push(r.request().postDataJSON()); return json(r, { ok: true }); }
    const { estado, items } = responder(lecturas++);
    return json(r, { items }, estado);
  });
  await page.goto('/notificaciones');
  return envios;
}

test('filtrar los que fallaron, reintentar uno y caber a 390 y 320', async ({ page, browserName }) => {
  const envios = await abrir(page, () => ({ estado: 200, items: [aviso('n1', 'Reserva confirmada', 'SENT'), aviso('n2', 'Pago fallido', 'FAILED', 'Buzón lleno')] }));
  await expect(page.getByText('Reserva confirmada')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Con fallo 1' }).tap();
  await expect(page.getByText('Reserva confirmada')).toHaveCount(0);
  await expect(page.getByText('Pago fallido')).toBeVisible();
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    if (browserName === 'chromium') await retratar(page, `test-results/capturas-rendimiento/manager-movil/avisos-lista-${ancho}.png`);
    await cabeDeLado(page, `avisos a ${ancho}`);
  }
  await page.getByRole('button', { name: 'Reintentar' }).tap();
  await expect.poll(() => envios).toEqual([{ notificationId: 'n2' }]);
});

test('si no carga, lo dice y deja reintentar; sin avisos, también lo dice', async ({ page }) => {
  let falla = true;
  await abrir(page, () => ({ estado: falla ? 500 : 200, items: [] }));
  await expect(page.getByText('No hemos podido cargar los avisos')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Todavía no ha salido ningún aviso')).toHaveCount(0);
  falla = false;
  await page.getByRole('button', { name: 'Reintentar' }).tap();
  await expect(page.getByText('Todavía no ha salido ningún aviso')).toBeVisible();
});
