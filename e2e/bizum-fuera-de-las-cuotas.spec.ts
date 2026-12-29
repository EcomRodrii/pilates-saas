import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { STRIPE_STUB } from './stripe-stub';

// ──────────────────────────────────────────────────────────────
// Bizum fuera de las cuotas.
//
// Bizum es un pago puntual: no deja tarjeta guardada. En una cuota (mensual,
// trimestral o anual — todas son `tipo: 'MENSUAL'` con su `periodicidadMeses`)
// el primer ciclo se cobraba y el siguiente no tenía con qué cobrarse solo: la
// alumna seguía con su plan sin pagar, o se quedaba sin su mensualidad.
//
// La cerradura está en el servidor (`/api/stripe/checkout` ignora `bizum` en
// una cuota); esto vigila la pantalla, que no debe ofrecer un botón que el
// servidor no va a atender. Con contraprueba: si el bono dejara de enseñar
// «Pagar con Bizum», la ausencia en las cuotas no probaría nada.
// ──────────────────────────────────────────────────────────────

const base = `/portal/${SLUG}`;

async function montar(page: Page, plan: { id: string; nombre: string; precio: number; tipo: string; sesiones?: number; periodicidadMeses?: number }) {
  await sembrarSociaLista(page);
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  f.planesTarifa = [{ studioId: STUDIO_ID, activo: true, ...plan }];
  (f.studio as Record<string, unknown>).stripeAccountId = 'acct_test';
  await page.route('**/api/public/studio-data', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) }));
  await page.route((u) => u.pathname === '/api/notifications', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], unread: 0 }) }));
  // Sin Stripe «cargado», `CheckoutEmbebido` no monta el formulario y ni el
  // botón de pagar ni el de Bizum existirían: la ausencia no probaría nada.
  await page.route('https://js.stripe.com/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@test.com' }),
  }));
  await page.route((u) => u.pathname === '/api/public/checkout-embebido', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ clientSecret: 'pi_x_secret_y', importe: plan.precio }),
  }));
}

async function abrirPago(page: Page, nombre: string, boton: 'Comprar' | 'Contratar') {
  await page.goto(`${base}/comprar`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(nombre)).toBeVisible({ timeout: 30_000 });
  // El botón lleva el importe desde P09 («Comprar por 70,00 €», «Contratar por 89,00 €/mes»).
  await page.locator('article').filter({ hasText: nombre }).getByRole('button', { name: new RegExp(`^${boton} por `) }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
}

test.describe('Bizum fuera de las cuotas', () => {
  test.describe.configure({ timeout: 120_000 });

  for (const [periodo, meses, precio] of [['mensual', 1, 89], ['trimestral', 3, 240], ['anual', 12, 890]] as const) {
    test(`una cuota ${periodo} se paga solo con tarjeta`, async ({ page }) => {
      const nombre = `Cuota ${periodo}`;
      await montar(page, { id: `p-${periodo}`, nombre, precio, tipo: 'MENSUAL', periodicidadMeses: meses });
      await abrirPago(page, nombre, 'Contratar');
      // Primero que el formulario de pago está: sin él, «no hay Bizum» sería verdad por no haber nada.
      await expect(page.getByRole('button', { name: `Pagar ${precio},00 €`, exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('button', { name: 'Pagar con Bizum' })).toHaveCount(0);
    });
  }

  test('contraprueba: un bono sí ofrece Bizum', async ({ page }) => {
    await montar(page, { id: 'p-bono', nombre: 'Bono Reformer', precio: 70, sesiones: 5, tipo: 'BONO' });
    await abrirPago(page, 'Bono Reformer', 'Comprar');
    await expect(page.getByRole('button', { name: 'Pagar 70,00 €', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Pagar con Bizum' })).toHaveCount(1);
  });

  // Si el formulario no carga y no se sabe cómo quedó el cobro, Bizum sería pagar a ciegas por otra vía.
  test('un bono cuyo formulario no carga no ofrece Bizum, tampoco mientras se consulta el cobro', async ({ page }) => {
    // La consulta tarda: sin bloquearlo, en ese rato se podría abrir otro cobro por Bizum.
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_CARGA_FALLA: 1, __TENTARE_PI_TARDA: 6000 }); });
    await montar(page, { id: 'p-bono', nombre: 'Bono Reformer', precio: 70, sesiones: 5, tipo: 'BONO' });
    await abrirPago(page, 'Bono Reformer', 'Comprar');
    await expect(page.getByRole('button', { name: 'Pagar 70,00 €', exact: true })).toBeDisabled({ timeout: 30_000 });
    await expect(page.getByText('Comprobando cómo ha quedado el pago…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pagar con Bizum' })).toHaveCount(0, { timeout: 2_000 });
    await expect(page.getByText('No vuelvas a pagar todavía', { exact: false })).toHaveCount(0);
    await expect(page.getByText('No vuelvas a pagar todavía', { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Pagar con Bizum' })).toHaveCount(0);
  });

  // La tarjeta rechazada deja su cobro pagable: el Bizum lo manda para que el servidor lo cierre antes, y si ya estaba
  // pagado se espera esa compra en vez de salir a pagar otra vez.
  test('⚠️ de la tarjeta al Bizum: manda el cobro que tenía en la hoja; si ya estaba pagado, espera su bono', async ({ page }) => {
    await montar(page, { id: 'p-bono', nombre: 'Bono Reformer', precio: 70, sesiones: 5, tipo: 'BONO' });
    const pedidos: Record<string, unknown>[] = [];
    await page.route((u) => u.pathname === '/api/stripe/checkout', (r) => {
      pedidos.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ codigo: 'pago-en-curso', pi: 'pi_x', error: 'Ya has pagado este bono.' }) });
    });
    await page.route((u) => u.pathname === '/api/public/estado-pago', (r) => r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ estado: 'en_proceso', compra: { entregada: true, plan: 'Bono Reformer', sesionesRestantes: 5, fechaFin: null } }),
    }));
    await abrirPago(page, 'Bono Reformer', 'Comprar');
    await page.getByRole('button', { name: 'Pagar con Bizum' }).click({ timeout: 30_000 });
    await expect(page.getByTestId('compra-entregada')).toContainText('Bono Reformer', { timeout: 30_000 });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ pagoAnterior: 'pi_x_secret_y', abandonaPagoAnterior: true, bizum: true });
  });
});
