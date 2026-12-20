import { test, expect, type Page } from '@playwright/test';
import { SLUG, SOCIO_ID, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { encenderDisenoNuevo } from './diseno-nuevo';
import { STRIPE_STUB } from './stripe-stub';

// Dos fallos vistos en producción (19-dic-2026):
//   1. sin ficha en el estudio, «Comprar» mandaba a la entrada, que devolvía a Inicio y perdía la compra;
//   2. una cuota que ya estaba activa se podía volver a pagar.
//
// ⚠️ Stripe y la API son simulados: no hay cobros. La regla del servidor («cuota-ya-activa», y antes de crear nada
// en Stripe) se prueba en lib/billing/cobro-cuota-online.test.ts; aquí, lo que hace la pantalla.

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const CUOTA = { id: 'plan-mes', studioId: STUDIO_ID, nombre: 'Cuota ilimitada', tipo: 'MENSUAL', precio: 60, activo: true };
const YA_ACTIVA = 'Ya tienes esta cuota activa: no hace falta que la pagues otra vez.';

test.describe.configure({ timeout: 150_000 });

async function montar(page: Page, o: { conFicha: boolean; checkout: { status?: number; body: unknown } }) {
  await sembrarSociaLista(page);
  await encenderDisenoNuevo(page);
  const c = { altas: 0, checkout: [] as Record<string, unknown>[] };
  let ficha = o.conFicha;
  const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
  Object.assign(f.studio as Record<string, unknown>, { stripeAccountId: 'acct_test_123' });
  f.planesTarifa = [CUOTA];
  // Los page.route propios, SIEMPRE después del andamiaje (gana el último registrado).
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(ficha ? f : { ...f, socia: null })));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(
    ficha ? json({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) : json({ error: 'sin ficha' }, 404),
  ));
  await page.route((u) => u.pathname === '/api/public/socio', (r) => { c.altas += 1; ficha = true; return r.fulfill(json({ ok: true })); });
  await page.route((u) => u.pathname === '/api/public/checkout-embebido', (r) => {
    c.checkout.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(json(o.checkout.body, o.checkout.status ?? 200));
  });
  await page.route('https://js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.goto(`/portal/${SLUG}/comprar`, { waitUntil: 'domcontentloaded' });
  return c;
}

const comprarCuota = (page: Page) => page.locator('main').getByRole('button', { name: /^(Contratar|Comprar)/ }).first();
const elementosStripe = (page: Page) => page.evaluate(() => (window as unknown as { __TENTARE_STRIPE_ELEMENTS?: unknown[] }).__TENTARE_STRIPE_ELEMENTS?.length ?? 0);

test('sin ficha: acepta las condiciones ahí mismo y llega al pago de LA CUOTA QUE ELIGIÓ', async ({ page }) => {
  const c = await montar(page, { conFicha: false, checkout: { body: { clientSecret: 'pi_3CuotaE2E00001_secret_x', importe: 60, descuento: 0, matricula: 0, total: 60 } } });
  await comprarCuota(page).click({ timeout: 60_000 });

  const condiciones = page.getByTestId('alta-al-reservar');
  await expect(condiciones).toBeVisible({ timeout: 30_000 });
  // Ni ha salido de la tienda ni ha creado nada todavía.
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/comprar$`));
  expect(c.checkout).toHaveLength(0);
  expect(c.altas).toBe(0);

  await condiciones.getByLabel('Tu nombre').fill('Ana Test');
  await condiciones.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();

  const compra = page.getByRole('dialog', { name: `Comprar ${CUOTA.nombre}` });
  await expect(compra).toBeVisible({ timeout: 30_000 });
  expect(c.altas).toBe(1);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/comprar$`));

  await compra.getByRole('button', { name: 'Continuar al pago' }).click();
  await expect(compra.getByTestId('fase-pagando')).toBeVisible({ timeout: 30_000 });
  expect(c.checkout).toHaveLength(1);
  expect(c.checkout[0].planId).toBe(CUOTA.id);
});

test('cuota ya activa: se dice, y no se abre ningún formulario de pago', async ({ page }) => {
  const c = await montar(page, { conFicha: true, checkout: { status: 409, body: { error: YA_ACTIVA, codigo: 'cuota-ya-activa' } } });
  await comprarCuota(page).click({ timeout: 60_000 });

  const compra = page.getByRole('dialog', { name: `Comprar ${CUOTA.nombre}` });
  await compra.getByRole('button', { name: 'Continuar al pago' }).click({ timeout: 30_000 });
  await expect(compra.getByRole('alert')).toHaveText(YA_ACTIVA, { timeout: 30_000 });
  await expect(compra.getByTestId('fase-pagando')).toHaveCount(0);
  expect(c.checkout).toHaveLength(1);
  expect(await elementosStripe(page)).toBe(0);
});
