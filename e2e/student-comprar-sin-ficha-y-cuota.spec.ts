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

async function montar(page: Page, o: { conFicha: boolean; checkout: { status?: number; body: unknown }; plan?: object }) {
  await sembrarSociaLista(page);
  await encenderDisenoNuevo(page);
  const c = { altas: 0, checkout: [] as Record<string, unknown>[] };
  let ficha = o.conFicha;
  const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
  Object.assign(f.studio as Record<string, unknown>, { stripeAccountId: 'acct_test_123' });
  f.planesTarifa = [o.plan ?? CUOTA];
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

test('⚠️ sin ficha y con la venta ya cerrada: se dice antes de pedirle que acepte nada', async ({ page }) => {
  const c = await montar(page, {
    conFicha: false, checkout: { status: 409, body: { codigo: 'plan-no-disponible' } },
    plan: {
      id: 'plan-comb', studioId: STUDIO_ID, nombre: 'Combinado de prueba', tipo: 'BONO', sesiones: 4, precio: 50, activo: true, validezDias: 30,
      tiposClaseIds: ['tc-r', 'tc-y'], repartoSesiones: [{ id: 'g1', sesiones: 2, tipos: ['tc-r'] }, { id: 'g2', sesiones: 2, tipos: ['tc-y'] }],
    },
  });
  await page.route((u) => u.pathname === '/api/public/venta-plan', (r) => r.fulfill(json({ aLaVenta: false })));
  await comprarCuota(page).click({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: /^Antes de comprar/ });
  await expect(hoja.getByRole('alert')).toContainText('Ya no está disponible.', { timeout: 30_000 });
  await expect(hoja.getByRole('button', { name: 'Continuar', exact: true })).toHaveCount(0);
  expect([c.altas, c.checkout.length]).toEqual([0, 0]);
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

test('bono con código y Bizum: si el total es otro, se dice, no se sale a pagar y al volver a pulsar se confirma ese', async ({ page }) => {
  const bono = { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 70, activo: true };
  await montar(page, { conFicha: true, plan: bono, checkout: { body: {
    clientSecret: 'pi_3BonoE2E000001_secret_x', importe: 56, descuento: 14, codigoAplicado: true, matricula: 0, total: 56,
  } } });
  await page.route((u) => u.pathname === '/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ ok: true, descuento: 14 })));
  const bizum: Record<string, unknown>[] = [];
  await page.route((u) => u.pathname === '/api/stripe/checkout', (r) => {
    bizum.push(r.request().postDataJSON() as Record<string, unknown>);
    // La segunda va sin `url`: la pantalla no navega fuera y basta con mirar lo que se ha mandado.
    return r.fulfill(bizum.length === 1
      ? json({ codigo: 'total-cambiado', totalCentimos: 6300, error: 'El total es ahora 63 €.' }, 409)
      : json({ error: 'Stripe de prueba' }, 500));
  });
  let salidas = 0;
  await page.route('https://checkout.stripe.com/**', (r) => { salidas += 1; return r.abort(); });

  await comprarCuota(page).click({ timeout: 60_000 });
  const compra = page.getByRole('dialog', { name: `Comprar ${bono.nombre}` });
  await compra.getByRole('textbox', { name: 'Código de descuento' }).fill('VERANO', { timeout: 30_000 });
  await compra.getByRole('button', { name: 'Aplicar' }).click();
  await expect(compra.getByTestId('codigo-resultado')).toContainText('Código aplicado', { timeout: 15_000 });
  await compra.getByRole('button', { name: 'Continuar al pago' }).click();

  const pagarConBizum = compra.getByRole('button', { name: 'Pagar con Bizum' });
  await expect(pagarConBizum).toBeVisible({ timeout: 30_000 });
  const condiciones = compra.getByRole('checkbox');
  if (await condiciones.count()) await condiciones.check();
  await pagarConBizum.click({ timeout: 30_000 });

  await expect(compra.getByTestId('bizum-total-cambiado')).toContainText(/63(,00)?\s€/, { timeout: 15_000 });
  expect(bizum).toHaveLength(1);
  expect(bizum[0]).toMatchObject({ planId: bono.id, codigoDescuento: 'VERANO', bizum: true, totalMostradoCentimos: 5600 });
  expect(salidas).toBe(0);

  await pagarConBizum.click();
  await expect.poll(() => bizum.length, { timeout: 15_000 }).toBe(2);
  expect(bizum[1]).toMatchObject({ codigoDescuento: 'VERANO', totalMostradoCentimos: 6300 });
});
