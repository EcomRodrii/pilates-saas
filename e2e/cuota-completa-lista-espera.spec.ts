import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SOCIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { STRIPE_STUB } from './stripe-stub';

// ROOM 58 · tienda de la alumna con una cuota COMPLETA: el botón «Avisarme cuando haya plaza» solo aparece si el servidor dice que
// los avisos están activos (`espera: true` en el 409 del cobro), y el alta manda solo estudio y cuota (la socia sale del token).
// Con los avisos apagados no se promete nada. Red simulada con datos ficticios para la pantalla; la ruta REAL se llama sin
// simular y comprueba que, con el interruptor de avisos apagado (el de CI), NO apunta a nadie.

const base = `/portal/${SLUG}`;
const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const PLANES = [
  { id: 'plan-mix4', studioId: STUDIO_ID, nombre: 'Mix 4', tipo: 'MENSUAL', sesiones: null, precio: 69, activo: true, periodicidadMeses: 1, limiteSemanal: 1, tiposClaseIds: ['tc-r'] },
];

async function montar(page: Page, completa: { espera: boolean }) {
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  f.planesTarifa = PLANES;
  f.tiposClase = [{ id: 'tc-r', studioId: STUDIO_ID, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }];
  (f.studio as Record<string, unknown>).stripeAccountId = 'acct_test_123';
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' })));
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(json({ error: 'Esta cuota está completa de momento.', codigo: 'CUPO_ALTAS_LLENO', espera: completa.espera }, 409)));
  const altas: Record<string, unknown>[] = [];
  await page.route('**/api/public/cuota-espera', (r) => {
    altas.push(r.request().postDataJSON() ?? {});
    return r.fulfill(json({ ok: true, posicion: 2, nueva: true }));
  });
  return altas;
}

async function intentarContratar(page: Page) {
  await page.goto(`${base}/comprar`, { waitUntil: 'domcontentloaded' });
  await page.locator('article').filter({ hasText: 'Mix 4' }).getByRole('button', { name: 'Contratar por 69,00 €/mes' }).click({ timeout: 60_000 });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
}

test.describe('Tienda · cuota completa', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 } });

  test('con avisos activos: ofrece «Avisarme», apunta sin mandar el cliente y no promete plaza ni cobro', async ({ page }) => {
    const altas = await montar(page, { espera: true });
    await intentarContratar(page);
    await expect(page.getByText('Esta cuota está completa de momento.')).toBeVisible();
    await page.getByRole('button', { name: 'Avisarme cuando haya plaza' }).click();
    await expect(page.getByText('Estás en la lista de espera')).toBeVisible();
    await expect(page.getByText(/Eres la número 2/)).toBeVisible();
    await expect(page.getByText(/No se ha reservado plaza ni se te ha cobrado nada/)).toBeVisible();
    expect(altas).toHaveLength(1);
    expect(altas[0]).toEqual({ studioId: STUDIO_ID, planId: 'plan-mix4' });
  });

  test('con avisos apagados: dice que está completa y NO ofrece apuntarse ni llama a la lista', async ({ page }) => {
    const altas = await montar(page, { espera: false });
    await intentarContratar(page);
    await expect(page.getByText('Esta cuota está completa de momento.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Avisarme/ })).toHaveCount(0);
    expect(altas).toHaveLength(0);
  });

  test('si al pagar la última plaza ya es de otra, dice que está completa y no culpa a la tarjeta', async ({ page }) => {
    await montar(page, { espera: false });
    // Al abrir aún había plaza; cuando pulsa «Pagar», su intento está cancelado y el servidor ya contesta «completa».
    await page.route(/js\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
    let intentos = 0;
    await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(++intentos === 1
      ? json({ clientSecret: 'pi_plaza_secret_x', importe: 69 })
      : json({ error: 'Esta cuota está completa de momento.', codigo: 'CUPO_ALTAS_LLENO', espera: false }, 409)));
    await page.addInitScript(() => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = 'canceled'; });
    await intentarContratar(page);
    const hoja = page.getByRole('dialog');
    const casilla = hoja.getByRole('checkbox');
    const pagar = hoja.getByRole('button', { name: /^Pagar 69/ });
    await expect(pagar).toBeVisible({ timeout: 30_000 });
    if (await casilla.count()) await casilla.check();
    await pagar.click();
    await expect(hoja.getByText('Esta cuota está completa de momento.')).toBeVisible();
    expect(intentos).toBe(2);
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_LLAMADAS?: number }).__TENTARE_CONFIRM_LLAMADAS ?? 0)).toBe(1);
  });

  test('si el intento se cerró y aún hay plaza, abre otro pago y lo explica', async ({ page }) => {
    await montar(page, { espera: false });
    await page.route(/js\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
    let intentos = 0;
    await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(json({ clientSecret: `pi_plaza${++intentos}_secret_x`, importe: 69 })));
    await page.addInitScript(() => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = 'canceled'; });
    await intentarContratar(page);
    const hoja = page.getByRole('dialog');
    const pagar = hoja.getByRole('button', { name: /^Pagar 69/ });
    await expect(pagar).toBeVisible({ timeout: 30_000 });
    const casilla = hoja.getByRole('checkbox');
    if (await casilla.count()) await casilla.check();
    await pagar.click();
    await expect(hoja.getByText('El pago anterior se cerró antes de terminar, quizá porque empezaste otro en otra pantalla, y con él no se te ha cobrado nada. Si llegaste a pagar en la otra, no pagues aquí: revisa antes Mi plan.', { exact: true })).toBeVisible();
    expect(intentos).toBe(2);
  });

  test('si el formulario llega ya cancelado, no se queda en gris: lo explica y deja volver a empezar', async ({ page }) => {
    await montar(page, { espera: false });
    await page.route(/js\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
    let intentos = 0;
    await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(json({ clientSecret: `pi_plaza${++intentos}_secret_x`, importe: 69 })));
    // Solo el primer formulario falla, y su cobro está cancelado (lo cerró otra pantalla).
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_CARGA_FALLA: 1, __TENTARE_PI_ESTADO: 'canceled' }); });
    await intentarContratar(page);
    const hoja = page.getByRole('dialog');
    await expect(hoja.getByText('con él no se te ha cobrado nada', { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(hoja.getByRole('button', { name: /^Pagar 69/ })).toHaveCount(0);
    expect(intentos).toBe(1);
    await hoja.getByRole('button', { name: 'Volver a empezar' }).click();
    await expect(hoja.getByRole('button', { name: /^Pagar 69/ })).toBeVisible();
    expect(intentos).toBe(2);
  });

  test('si el formulario no carga y no se sabe cómo quedó el cobro, no lo da por cerrado', async ({ page }) => {
    await montar(page, { espera: false });
    await page.route(/js\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
    await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(json({ clientSecret: 'pi_plaza1_secret_x', importe: 69 })));
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_CARGA_FALLA: 1 }); });
    await intentarContratar(page);
    const hoja = page.getByRole('dialog');
    await expect(hoja.getByText('No se ha podido cargar el formulario de pago y no sabemos cómo ha quedado este intento. No vuelvas a pagar todavía: pulsa «Cancelar» y revisa antes tu plan, bonos o reservas. Si tienes dudas, escribe al estudio.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(hoja.getByText('No se ha podido cargar el pago', { exact: true })).toBeVisible();
    await expect(hoja.getByRole('button', { name: 'Volver a empezar' })).toHaveCount(0);
    await expect(hoja.getByRole('button', { name: /^Pagar 69/ })).toBeDisabled();
    await expect(hoja.getByText(/no se (te )?ha (cobrado|realizado)|vuelve a intentarlo|No hemos podido procesar/i)).toHaveCount(0);
  });

  test('la ruta REAL, con el interruptor de avisos apagado, no apunta a nadie (409 ESPERA_DESACTIVADA, sin sesión)', async ({ request }) => {
    const r = await request.post('/api/public/cuota-espera', { data: { studioId: STUDIO_ID, planId: 'plan-mix4' } });
    expect(r.status()).toBe(409);
    expect((await r.json()).codigo).toBe('ESPERA_DESACTIVADA');
  });
});
