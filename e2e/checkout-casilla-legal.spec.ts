import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { STRIPE_STUB } from './stripe-stub';

// ─────────────────────────────────────────────────────────────────────────────
// La casilla de aceptación en el checkout.
//
// Antes, lo único «legal» que veía la clienta al pagar era el aviso de Stripe,
// que va sobre el MEDIO DE PAGO. Ahora hay una casilla que tiene que marcar, y
// hasta que la marca no se crea ningún cobro: va ANTES de «Continuar al pago»,
// porque el servidor exige la aceptación y la sella al crear el cobro.
//
// Lo que se vigila:
//
//  · Nace SIN marcar. Una casilla premarcada no es una aceptación: es un
//    trámite que alguien atravesó sin mirar.
//  · «Continuar al pago» está BLOQUEADO hasta marcarla — no basta con enseñar
//    el texto — y lo que viaja al servidor dice que la ha aceptado.
//  · Los documentos se pueden LEER ahí mismo. «Acepto» sobre algo que no se
//    puede abrir no significa nada.
//  · Sin textos que enseñar no hay casilla, en vez de una que bloquee el pago
//    contra documentos que no existen.
// ─────────────────────────────────────────────────────────────────────────────

const base = `/portal/${SLUG}`;

const LEGAL = {
  politicaPrivacidad: 'Política de privacidad de Pilates Centro. Responsable: Pilates Centro SL, NIF B00000000.',
  terminosServicio: 'Condiciones del servicio. Cancelación gratuita hasta 12 horas antes.',
};

async function montar(page: Page, opts: { conTextos?: boolean; rechazo?: { codigo: string; error: string } } = {}) {
  await sembrarSociaLista(page);
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  f.planesTarifa = [{ id: 'p-ref', studioId: STUDIO_ID, nombre: 'Bono Reformer', precio: 70, sesiones: 5, activo: true, tipo: 'BONO' }];
  const studio = f.studio as Record<string, unknown>;
  studio.stripeAccountId = 'acct_test';
  if (opts.conTextos !== false) {
    studio.politicaPrivacidad = LEGAL.politicaPrivacidad;
    studio.terminosServicio = LEGAL.terminosServicio;
  } else {
    studio.politicaPrivacidad = null;
    studio.terminosServicio = null;
  }
  await page.route('**/api/public/studio-data', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) }));
  await page.route((u) => u.pathname === '/api/notifications', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], unread: 0 }) }));
  // Con `js.stripe.com` abortado, `CheckoutEmbebido` cae a su aviso de «no se
  // ha podido cargar el pago» y NO monta el formulario: ni Payment Element, ni
  // botón de pagar, ni casilla. Hace falta que Stripe «cargue».
  await page.route('https://js.stripe.com/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@test.com' }),
  }));
  const cobros: Record<string, unknown>[] = [];
  await page.route((u) => u.pathname === '/api/public/checkout-embebido', (r) => {
    cobros.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: opts.rechazo ? 409 : 200, contentType: 'application/json', body: JSON.stringify(opts.rechazo ?? { clientSecret: 'pi_x_secret_y', importe: 70 }) });
  });
  return cobros;
}

async function abrirCompra(page: Page) {
  await page.goto(`${base}/comprar`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Bono Reformer')).toBeVisible({ timeout: 30_000 });
  await page.locator('article').filter({ hasText: 'Bono Reformer' }).getByRole('button', { name: 'Comprar' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

const continuar = (page: Page) => page.getByRole('button', { name: 'Continuar al pago' });

test.describe('Casilla de aceptación en el checkout', () => {
  test('nace sin marcar, y hasta marcarla no se crea ningún cobro', async ({ page }) => {
    const cobros = await montar(page);
    await abrirCompra(page);

    const casilla = page.getByRole('checkbox');
    await expect(casilla).toBeVisible({ timeout: 30_000 });
    // Premarcada no sería una aceptación, sería un trámite atravesado sin mirar.
    await expect(casilla).not.toBeChecked();
    await expect(continuar(page)).toBeDisabled();

    // Y se puede volver atrás: desmarcarla vuelve a bloquear.
    await casilla.check();
    await expect(continuar(page)).toBeEnabled();
    await casilla.uncheck();
    await expect(continuar(page)).toBeDisabled();
    expect(cobros).toHaveLength(0);

    await casilla.check();
    await continuar(page).click();
    // Las DOS puertas de cobro, ya aceptadas las condiciones, y sin volver a preguntarlas.
    await expect(page.getByRole('button', { name: 'Pagar 70,00 €' })).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Pagar con Bizum' })).toBeEnabled();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    expect(cobros).toHaveLength(1);
    expect(cobros[0]).toMatchObject({ planId: 'p-ref', aceptaCondiciones: true });
  });

  test('con Bizum también viaja que las ha aceptado', async ({ page }) => {
    await montar(page);
    const bizum: Record<string, unknown>[] = [];
    await page.route((u) => u.pathname === '/api/stripe/checkout', (r) => {
      bizum.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Bizum no está disponible ahora.' }) });
    });
    await abrirCompra(page);
    await page.getByRole('checkbox').check();
    await continuar(page).click();
    await page.getByRole('button', { name: 'Pagar con Bizum' }).click({ timeout: 30_000 });
    await expect.poll(() => bizum.length).toBe(1);
    expect(bizum[0]).toMatchObject({ aceptaCondiciones: true });
  });

  test('si el servidor dice que falta aceptarlas, se le dice y no hay formulario de pago', async ({ page }) => {
    // La pantalla abierta de antes no traía los textos: el servidor es quien lo exige.
    await montar(page, { conTextos: false, rechazo: { codigo: 'acepta-condiciones', error: 'Debes aceptar las condiciones del servicio y la política de privacidad.' } });
    await abrirCompra(page);
    await continuar(page).click();
    await expect(page.getByText(/ha actualizado sus condiciones/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Intentar de nuevo' }), 'daría lo mismo').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pagar 70,00 €' })).toHaveCount(0);
  });

  test('los documentos se pueden leer ahí mismo', async ({ page }) => {
    // «Acepto» sobre algo que no se puede abrir no significa nada.
    await montar(page);
    await abrirCompra(page);

    await page.getByRole('button', { name: 'condiciones del servicio' }).click();
    await expect(page.getByText(/Cancelación gratuita hasta 12 horas antes/)).toBeVisible();

    await page.getByRole('button', { name: 'política de privacidad' }).click();
    await expect(page.getByText(/Responsable: Pilates Centro SL/)).toBeVisible();
    // Leerlos no los acepta.
    await expect(page.getByRole('checkbox')).not.toBeChecked();
  });

  test('sin textos que enseñar no hay casilla, y el pago no queda bloqueado', async ({ page }) => {
    // Una casilla que exige aceptar documentos inexistentes dejaría al estudio
    // sin poder cobrar. El servidor compone los efectivos, así que este caso es
    // el de un payload que no los trae; el pago sigue su curso.
    await montar(page, { conTextos: false });
    await abrirCompra(page);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await continuar(page).click();

    await expect(page.getByRole('button', { name: 'Pagar 70,00 €' })).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('checkbox')).toHaveCount(0);
  });
});
