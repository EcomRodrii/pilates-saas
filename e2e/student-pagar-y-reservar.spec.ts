import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SESION_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { STRIPE_STUB } from './stripe-stub';

// P06 · Fase A (6-oct-2026): pagar y reservar UNA clase sin salir de su ficha.
//
// Antes, sin bono, «Ver cómo venir» llevaba a la tienda: comprar el bono, volver, reservar. Y el cobro no
// miraba si quedaba plaza PARA ELLA: con la clase llena se cobraba y luego no había sitio. Ahora:
//   1. la hoja pregunta al servidor (opciones-clase) si hay plaza y con qué puede venir;
//   2. en la MISMA pantalla pone la tarjeta (o Apple Pay); al pulsar se crea el cobro (el servidor vuelve a comprobar
//      la plaza) y 3. Stripe cobra;
//   4. «Reservada ✓» SOLO cuando estado-pago dice «confirmada»; si no hubo plaza, lo que tiene a su favor.
//
// Contadores en TODOS los caminos: «no cobró» o «no dijo ✓» solo valen si se demuestra que preguntó.
// Solo Chromium: es lógica de negocio y la app de la alumna ya pasa por WebKit en sus pantallas propias.

const base = `/portal/${SLUG}`;
const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const SUELTA = { id: 'plan-suelta', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1, precio: 15, activo: true };
const BONO = { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 96, activo: true };
const OPCIONES = [
  { tipo: 'suelta', planId: 'plan-suelta', nombre: 'Clase suelta', importe: 15, sesiones: 1, precioPorClase: 15, validezDias: null, quedanTrasEsta: 0 },
  { tipo: 'bono', planId: 'plan-bono', nombre: 'Bono 8 sesiones', importe: 96, sesiones: 8, precioPorClase: 12, ahorroPct: 20, validezDias: 90, quedanTrasEsta: 7 },
];
const PI = 'pi_3ClaseE2E000001';
const OK_OPCIONES = { pagosOnline: true, plaza: { ok: true }, precioEspecial: false, opciones: OPCIONES };

type Resp = { status?: number; body?: unknown; abortar?: boolean };

async function montar(page: Page, o: {
  opciones?: (n: number) => Resp;
  checkout?: (n: number) => Resp;
  estado?: (n: number) => Resp;
  confirm?: string;
  /** El estudio con sus propias condiciones: hay casilla que marcar antes de confirmar. */
  condiciones?: boolean;
  /** Otro id de estudio en todo lo que devuelve `studio-data` (el diagnóstico va por estudio). */
  estudio?: string;
} = {}) {
  await sembrarSociaLista(page);
  const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
  Object.assign(f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
  if (o.condiciones) Object.assign(f.studio as Record<string, unknown>, { politicaPrivacidad: 'Privacidad de prueba.', terminosServicio: 'Condiciones de prueba.' });
  f.planesTarifa = [SUELTA, BONO, { ...BONO, id: 'plan-mes', nombre: 'Mensual ilimitado', tipo: 'MENSUAL', sesiones: null, precio: 89 }];
  // Los page.route propios, SIEMPRE después del andamiaje (gana el último registrado).
  // El portal resuelve el id del estudio por su slug contra `rest/v1`: con otro estudio, también aquí.
  if (o.estudio) { const id = o.estudio; await page.route('**/rest/v1/**', (r) => r.fulfill({ ...json({ id }), headers: { 'access-control-allow-origin': '*' } })); }
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(o.estudio ? JSON.parse(JSON.stringify(f).replaceAll(STUDIO_ID, o.estudio)) : f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(
    json({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@test.com' }),
  ));
  await page.route('https://js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  if (o.confirm) {
    const modo = o.confirm;
    await page.addInitScript((m) => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = m; }, modo);
  }
  const c = { opciones: [] as unknown[], checkout: [] as Record<string, unknown>[], estado: [] as string[], reservas: 0 };
  const servir = (resp: Resp) => (resp.abortar ? null : json(resp.body ?? {}, resp.status ?? 200));
  await page.route((u) => u.pathname === '/api/public/opciones-clase', (r) => {
    c.opciones.push(r.request().postDataJSON());
    const s = servir((o.opciones ?? (() => ({ body: OK_OPCIONES })))(c.opciones.length));
    return s ? r.fulfill(s) : r.abort();
  });
  await page.route((u) => u.pathname === '/api/public/checkout-embebido', (r) => {
    c.checkout.push(r.request().postDataJSON() as Record<string, unknown>);
    const s = servir((o.checkout ?? (() => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0 } })))(c.checkout.length));
    return s ? r.fulfill(s) : r.abort();
  });
  await page.route((u) => u.pathname === '/api/public/estado-pago', (r) => {
    c.estado.push(r.request().url());
    const s = servir((o.estado ?? (() => ({ body: { estado: 'en_proceso' } })))(c.estado.length));
    return s ? r.fulfill(s) : r.abort();
  });
  await page.route('**/api/public/reserva', (r) => {
    if (r.request().method() === 'POST') c.reservas += 1;
    return r.fulfill(json({ error: 'no debería reservarse por aquí' }, 400));
  });
  return c;
}

async function abrirPago(page: Page, ruta = base) {
  await page.goto(`${ruta}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
  // Sin nada con qué venir y pagable aquí, «Reservar clase» abre directamente la pantalla de pagar (sin hoja en medio).
  await page.getByRole('button', { name: /^Reservar clase$/ }).first().click({ timeout: 45_000 });
}

const boton = (page: Page) => page.getByRole('button', { name: /^(Reservar|Comprar) ahora/ });
const precio = (page: Page) => page.locator('.reserva__precio');
/** La pestaña de la cartera solo sale cuando Stripe dice que el dispositivo la tiene. */
const aApplePay = (page: Page) => page.getByRole('button', { name: 'Apple Pay', exact: true }).click({ timeout: 30_000 });

const confirmLlamadas = (page: Page) =>
  page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_LLAMADAS?: number }).__TENTARE_CONFIRM_LLAMADAS ?? 0);

/** Adelanta el reloj de la página para no esperar los ~35 s del sondeo de verdad. */
async function adelantar(page: Page, veces: number) {
  for (let i = 0; i < veces; i++) {
    await page.clock.fastForward(9_000);
    await page.waitForTimeout(150);
  }
}

test.describe('Student PWA · pagar y reservar una clase (P06)', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

  test('camino feliz: plaza comprobada → cobro con la clase → «Reservada» solo cuando el servidor la confirma', async ({ page }) => {
    const c = await montar(page, { estado: (n) => ({ body: n < 2 ? { estado: 'en_proceso' } : { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }) });
    await abrirPago(page);
    await expect(page.getByTestId('pagar-clase-elegir')).toBeVisible({ timeout: 30_000 });
    expect(c.opciones).toHaveLength(1);
    expect(c.opciones[0]).toMatchObject({ studioId: STUDIO_ID, sesionId: SESION_ID });
    // Las formas de venir con su precio; por defecto, la primera.
    await expect(page.getByRole('radio')).toHaveCount(2);
    // UNA pantalla: el formulario de pago está a la vista y no se ha creado ningún cobro.
    await expect(page.getByTestId('tarjeta-en-reserva')).toBeVisible({ timeout: 30_000 });
    await expect(precio(page)).toHaveText('15 €');
    expect(c.checkout).toHaveLength(0);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    expect(c.checkout).toHaveLength(1);
    expect(c.checkout[0]).toMatchObject({ studioId: STUDIO_ID, planId: 'plan-suelta', sesionId: SESION_ID, aceptaCondiciones: true });
    expect(c.estado.length).toBeGreaterThanOrEqual(2);
    expect(c.estado[0]).toContain(`pi=${PI}`);
    expect(await confirmLlamadas(page)).toBe(1);
    expect(c.reservas, 'la reserva la hace el servidor tras cobrar, no la app').toBe(0);
  });

  test('código de descuento: lo comprueba el servidor, se manda con el cobro y el total es el que él dice', async ({ page }) => {
    const c = await montar(page, {
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 12, descuento: 3, matricula: 0, total: 12 } }),
    });
    const pedidos: Record<string, unknown>[] = [];
    await page.route((u) => u.pathname === '/api/public/validar-codigo-descuento', (r) => {
      const b = r.request().postDataJSON() as Record<string, unknown>;
      pedidos.push(b);
      return r.fulfill(json(b.codigo === 'VERANO' ? { ok: true, descuento: 3 } : { ok: false, motivo: 'Ese código no existe' }));
    });
    await abrirPago(page);
    await expect(page.getByTestId('pagar-clase-elegir')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Código promocional' }).click();
    const campo = page.getByRole('textbox', { name: 'Código promocional' });
    await campo.fill('nada');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText('Ese código no existe')).toBeVisible();
    await campo.fill('verano');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText('VERANO')).toBeVisible();
    expect(pedidos.at(-1)).toMatchObject({ studioId: STUDIO_ID, codigo: 'VERANO', subtotal: 15 });
    // El desglose y el botón dicen el total con el código; el que se cobra lo dice el servidor al crear el cobro.
    await expect(page.locator('.reserva__desglose')).toContainText('−3 €');
    await expect(precio(page)).toHaveText('12 €');
    await boton(page).click();
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-suelta', codigoDescuento: 'VERANO' });
  });

  test('clase llena con lista de espera: compra un bono (sin la clase) y con él se apunta; «Estás la 2.ª»', async ({ page }) => {
    const bono = OPCIONES[1];
    const c = await montar(page, {
      opciones: () => ({ body: {
        pagosOnline: true, precioEspecial: false, opciones: [],
        rechazo: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.', posicionEspera: 2 },
        espera: { posicionEspera: 2, opciones: [bono] },
      } }),
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 96, descuento: 0, matricula: 0, total: 96 } }),
      estado: (n) => ({ body: n < 2 ? { estado: 'en_proceso' } : { estado: 'en_proceso', compra: { entregada: true, plan: 'Bono 8 sesiones', sesionesRestantes: 8, fechaFin: null } } }),
    });
    const apuntes: unknown[] = [];
    await page.route('**/api/public/reserva', (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      apuntes.push(r.request().postDataJSON());
      return r.fulfill(json({ ok: true, estado: 'LISTA_ESPERA', posicionEspera: 2, reservaId: 'res-espera' }));
    });
    await abrirPago(page);
    await expect(page.getByTestId('reserva-espera')).toContainText('serías la 2.ª', { timeout: 30_000 });
    await page.waitForTimeout(800);
    await expect(page.getByRole('heading', { name: 'Elige tu bono' })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(1);
    expect(apuntes, 'nada antes de pagar').toHaveLength(0);
    await expect(precio(page)).toHaveText('96 €');
    await page.getByRole('button', { name: 'Pagar y apuntarme' }).click({ timeout: 30_000 });
    // La compra es la de la tienda: sin la clase (no se retiene una plaza que no hay).
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-bono' });
    expect(c.checkout[0].sesionId).toBeUndefined();
    await expect(page.getByText('Pago hecho. Apuntándote a la lista de espera…')).toBeVisible({ timeout: 15_000 });
    expect(apuntes, 'no se apunta hasta que el servidor da el bono por entregado').toHaveLength(0);
    await adelantar(page, 2);
    await expect(page.getByTestId('pago-clase-espera-apuntada')).toContainText('Estás la 2.ª en la lista de espera', { timeout: 20_000 });
    expect(apuntes).toHaveLength(1);
    expect(apuntes[0]).toMatchObject({ sesionId: SESION_ID });
  });

  // Si el botón aparte no llega a salir (pasó en un iPhone real), Apple Pay sigue estando en el formulario de Stripe.
  // Con tarjeta (dispositivo sin Apple Pay) y con Apple Pay: dos pulsaciones seguidas son UN cobro y UNA confirmación.
  for (const metodo of ['card', 'apple_pay'] as const) {
    test(`pago dentro del formulario (${metodo}): pulsar dos veces no cobra ni confirma dos veces`, async ({ page }) => {
      await page.addInitScript((m) => { (window as unknown as { __TENTARE_PAGA_CON: string }).__TENTARE_PAGA_CON = m; }, metodo);
      const c = await montar(page, { estado: () => ({ body: { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }) });
      await abrirPago(page);
      await expect(boton(page)).toBeEnabled({ timeout: 30_000 });
      // En la misma pantalla y con las dos cerradas: se elige sin abrir nada.
      expect(await page.evaluate(() => (window as unknown as { __TENTARE_PAYMENT_OPTS: unknown }).__TENTARE_PAYMENT_OPTS))
        .toMatchObject({ layout: { type: 'accordion', defaultCollapsed: true }, wallets: { applePay: 'auto', googlePay: 'auto', link: 'never' } });
      await expect(boton(page)).toBeEnabled();
      // Los dos clics en el mismo turno, antes de que React llegue a desactivar el botón.
      await boton(page).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
      await adelantar(page, 2);
      await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
      expect(c.checkout).toHaveLength(1);
      expect(await confirmLlamadas(page)).toBe(1);
      expect(c.reservas).toBe(0);
    });
  }

  // Cuota y suelta al MISMO precio (el caso real) y con Apple Pay elegido dentro del formulario.
  const CUOTA_IGUAL = { tipo: 'cuota', planId: 'plan-mes', nombre: 'Mensual ilimitado', importe: 15, sesiones: 0, precioPorClase: 15, meses: 1, validezDias: null, quedanTrasEsta: 0 };
  const usoFuturoAlConfirmar = (page: Page) =>
    page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_USO_FUTURO?: string | null }).__TENTARE_CONFIRM_USO_FUTURO);
  const conApplePayDentro = (page: Page) =>
    page.addInitScript(() => { (window as unknown as { __TENTARE_PAGA_CON: string }).__TENTARE_PAGA_CON = 'apple_pay'; });
  const elegirCuota = async (page: Page) => {
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await expect(page.getByTestId('cuota-condiciones')).toBeVisible();
  };
  const opcionesConCuota = () => ({ body: { ...OK_OPCIONES, opciones: [...OPCIONES, CUOTA_IGUAL] } });

  test('⚠️ de cuota a clase suelta: el formulario ya no pide guardar la tarjeta, y se cobra una vez', async ({ page }) => {
    await conApplePayDentro(page);
    const c = await montar(page, { opciones: opcionesConCuota });
    await abrirPago(page);
    await elegirCuota(page);
    // El selector sigue a la vista: se vuelve a la suelta sin salir de la hoja.
    await page.locator('.opciones-pago [data-plan="plan-suelta"]').click();
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(1);
    expect(c.checkout[0]).not.toMatchObject({ planId: 'plan-mes' });
    // Lo que Stripe compara con el cobro del servidor, que para una suelta no lleva `setup_future_usage`.
    expect(await usoFuturoAlConfirmar(page)).toBeNull();
  });

  test('⚠️ de clase suelta a cuota del mismo precio: el formulario sí declara que la guarda', async ({ page }) => {
    await conApplePayDentro(page);
    const c = await montar(page, {
      opciones: opcionesConCuota,
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0, total: 15 } }),
    });
    await abrirPago(page);
    await elegirCuota(page);
    await page.getByRole('button', { name: /^Comprar ahora/ }).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-mes' });
    expect(await usoFuturoAlConfirmar(page)).toBe('off_session');
  });

  test('un rechazo técnico de Stripe se cuenta en español, sin su texto, y reintentar usa el mismo cobro', async ({ page }) => {
    const c = await montar(page, { confirm: 'integracion' });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('El pago no se ha completado. No te hemos cobrado nada.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('setup_future_usage')).toHaveCount(0);
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page)).toBe(2);
    expect(c.checkout).toHaveLength(1);
  });

  test('cuota mensual: se ofrece, dice que se renueva y el cobro va con ella', async ({ page }) => {
    const cuota = { tipo: 'cuota', planId: 'plan-mes', nombre: 'Mensual ilimitado', importe: 89, sesiones: 0, precioPorClase: 89, meses: 1, validezDias: null, quedanTrasEsta: 0 };
    const c = await montar(page, {
      opciones: () => ({ body: { ...OK_OPCIONES, opciones: [...OPCIONES, cuota] } }),
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 89, descuento: 0, matricula: 0, total: 89 } }),
    });
    await abrirPago(page);
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await expect(page.getByText('Cuota: se renueva y se cobra cada mes.')).toBeVisible();
    await expect(precio(page)).toHaveText('89 €');
    // Antes de confirmar, junto al botón: lo de hoy (entero, aunque la tienda prorratee) y la renovación.
    await expect(page.getByTestId('cuota-condiciones')).toHaveText('Hoy pagas 89 €, la cuota completa. Se renueva y se cobra 89 € cada mes.');
    expect(c.checkout).toHaveLength(0);
    await page.getByRole('button', { name: /^Comprar ahora/ }).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-mes', sesionId: SESION_ID });
  });

  test('Apple Pay del formulario cerrado sin pagar: lo dice, no crea ni confirma nada y se puede pagar con Tarjeta', async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_PAGA_CON: 'apple_pay', __TENTARE_CARTERA_CANCELADA: true }); });
    const c = await montar(page, { estado: () => ({ body: { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }) });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByTestId('fallo-pago')).toHaveText('No se ha completado el pago con Apple Pay. No te hemos cobrado nada.', { timeout: 15_000 });
    expect(c.checkout).toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
    // Sigue en la misma pantalla: elige Tarjeta y paga, con un solo cobro.
    await expect(page.getByTestId('tarjeta-en-reserva')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __TENTARE_ELEGIR: (t: string) => void }).__TENTARE_ELEGIR('card'));
    await expect(boton(page)).toBeEnabled();
    await boton(page).click();
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    expect(c.checkout).toHaveLength(1);
    expect(await confirmLlamadas(page)).toBe(1);
  });

  test('Apple Pay: un toque desde la Reserva crea el cobro en el servidor y lo confirma con ESE importe', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    const c = await montar(page, {
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0, total: 15 } }),
      estado: (n) => ({ body: n < 2 ? { estado: 'en_proceso' } : { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }),
    });
    await abrirPago(page);
    await aApplePay(page);
    await expect(page.getByTestId('pago-expres')).toBeVisible();
    // Con su pestaña propia, el formulario de tarjeta no la ofrece otra vez.
    await expect.poll(() => page.evaluate(() => (window as unknown as { __TENTARE_PAYMENT_OPTS: { wallets: Record<string, string> } }).__TENTARE_PAYMENT_OPTS.wallets.applePay)).toBe('never');
    await expect(boton(page), 'un solo botón: el del método elegido').toHaveCount(0);
    // El importe que vería en la hoja de Apple Pay: el de la opción elegida, en céntimos.
    const expres = await page.evaluate(() => (window as unknown as { __TENTARE_ELEMENTS_EXPRES: { amount: number; currency: string; mode: string }[] }).__TENTARE_ELEMENTS_EXPRES);
    expect(expres.at(-1)).toMatchObject({ mode: 'payment', amount: 1500, currency: 'eur' });
    expect(c.checkout, 'ni un cobro antes del «sí» de Apple Pay').toHaveLength(0);
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_PAGAR: () => boolean }).__TENTARE_EXPRESS_PAGAR())).toBe(true);
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-suelta', sesionId: SESION_ID });
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_SECRETOS: string[] }).__TENTARE_CONFIRM_SECRETOS)).toEqual([`${PI}_secret_x`]);
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    expect(c.reservas, 'la reserva la hace el servidor tras cobrar').toBe(0);
  });

  test('Apple Pay que Stripe anuncia DESPUÉS de montarse: sale su pestaña', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS_TARDE: boolean }).__TENTARE_EXPRESS_TARDE = true; });
    await montar(page);
    await abrirPago(page);
    await expect(page.getByRole('button', { name: 'Apple Pay', exact: true })).toBeVisible({ timeout: 30_000 });
  });

  for (const orden of ['antes', 'despues'] as const) {
    test(`Apple Pay retirado por el aviso nuevo ${orden} del «ready»: no se ofrece`, async ({ page }) => {
      await page.addInitScript((o) => { Object.assign(window, { __TENTARE_EXPRESS: true, __TENTARE_EXPRESS_QUITADO: o }); }, orden);
      await montar(page);
      await abrirPago(page);
      await page.waitForFunction(() => (window as unknown as { __TENTARE_EXPRESS_AVISADO?: boolean }).__TENTARE_EXPRESS_AVISADO);
      await expect(page.getByTestId('tarjeta-en-reserva')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('button', { name: 'Apple Pay', exact: true })).toHaveCount(0);
      await expect(boton(page)).toBeVisible();
    });
  }

  // Los dos casos corren SIEMPRE (también en CI, sin variables de entorno): el no autorizado y `studio-1`, la
  // excepción temporal de `lib/student/diagnostico-wallet.ts`. Al retirarla, se borra el segundo.
  for (const { estudio, autorizado } of [{ estudio: STUDIO_ID, autorizado: false }, { estudio: 'studio-1', autorizado: true }]) {
    test(autorizado ? 'diagnóstico de Apple Pay en el estudio autorizado: textos fijos y cuenta enmascarada' : 'en un estudio sin autorizar no hay diagnóstico de Apple Pay, por mucho que se toque', async ({ page }) => {
      await montar(page, { estudio });
      // El id lo resuelve el SERVIDOR por el slug (`lib/studio-seo.ts`, solo en E2E).
      await abrirPago(page, autorizado ? base.replace(SLUG, 'tentare-soporte') : base);
      await expect(page.getByTestId('tarjeta-en-reserva')).toBeVisible({ timeout: 30_000 });
      const titulo = page.getByRole('heading', { name: 'Método de pago' });
      for (let i = 0; i < 8; i++) await titulo.click();
      const cuadro = page.getByTestId('diagnostico-applepay');
      if (!autorizado) return void (await expect(cuadro).toHaveCount(0));
      await expect(cuadro).toContainText('Aviso «listo»: Apple Pay no · Google Pay no');
      await expect(cuadro).toContainText('Cuenta de Stripe: acct_…');
      await expect(cuadro).not.toContainText(/acct_[A-Za-z0-9]{5,}/);
    });
  }

  test('Apple Pay: si el servidor cobraría otro total, no se confirma nada y se enseña el suyo', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    await montar(page, {
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 20, total: 35 } }),
    });
    await abrirPago(page);
    await aApplePay(page);
    await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_PAGAR: () => boolean }).__TENTARE_EXPRESS_PAGAR());
    await expect(page.getByTestId('total-cambiado')).toContainText('El total final es 35 €', { timeout: 15_000 });
    await expect(precio(page)).toHaveText('35 €');
    await expect(page.locator('.reserva__desglose')).toContainText('Matrícula');
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_FALLOS?: number }).__TENTARE_EXPRESS_FALLOS ?? 0)).toBe(1);
    expect(await confirmLlamadas(page), 'no se confirma un cargo distinto del que vio').toBe(0);
  });

  test('la matrícula prevista se suma al total antes de pagar (y al importe de Apple Pay)', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    await montar(page, {
      opciones: () => ({ body: { ...OK_OPCIONES, opciones: [{ ...OPCIONES[0], matricula: 20 }, OPCIONES[1]] } }),
    });
    await abrirPago(page);
    await expect(page.locator('.reserva__desglose')).toContainText('Matrícula', { timeout: 30_000 });
    await expect(precio(page)).toHaveText('35 €');
    await aApplePay(page);
    await expect(page.getByTestId('pago-expres')).toBeVisible();
    const expres = await page.evaluate(() => (window as unknown as { __TENTARE_ELEMENTS_EXPRES: { amount: number }[] }).__TENTARE_ELEMENTS_EXPRES);
    expect(expres.at(-1)?.amount).toBe(3500);
  });

  test('sin código aplicado no se manda ninguno, aunque se haya escrito uno que no valía', async ({ page }) => {
    const c = await montar(page, {});
    await page.route((u) => u.pathname === '/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ ok: false, motivo: 'Ya ha caducado' })));
    await abrirPago(page);
    await expect(page.getByTestId('pagar-clase-elegir')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Código promocional' }).click();
    await page.getByRole('textbox', { name: 'Código promocional' }).fill('VIEJO');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText('Ya ha caducado')).toBeVisible();
    await page.keyboard.press('Escape');
    await boton(page).click();
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0].codigoDescuento).toBeUndefined();
  });

  test('⚠️ el servidor cobraría más (matrícula): con tarjeta tampoco se confirma; se enseña su total y se vuelve a pulsar', async ({ page }) => {
    const c = await montar(page, { checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 10, total: 25 } }) });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByTestId('total-cambiado')).toContainText('El total final es 25 €', { timeout: 30_000 });
    await expect(precio(page)).toHaveText('25 €');
    expect(await confirmLlamadas(page), 'nunca un cargo distinto del que se veía').toBe(0);
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page), { timeout: 15_000 }).toBe(1);
    expect(c.checkout, 'el mismo cobro: no se crea otro').toHaveLength(1);
  });

  // El historial de verdad, con el router de Next: una entrada mientras la hoja está abierta, y ninguna de más.
  const largo = (page: Page) => page.evaluate(() => window.history.length);
  const hojaPago = (page: Page) => page.locator('.opciones-pago');

  test('⚠️ «atrás» y la X cierran la hoja, dejan en la ficha y no acumulan entradas', async ({ page }) => {
    await montar(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await abrirPago(page);
    await expect(hojaPago(page)).toBeVisible({ timeout: 30_000 });
    const direccion = page.url();
    const abierta = await largo(page);

    await page.goBack();
    await expect(hojaPago(page)).toHaveCount(0);
    expect(page.url()).toBe(direccion);

    for (const cerrar of ['X', 'atrás', 'X']) {
      await page.getByRole('button', { name: /^Reservar clase$/ }).first().click();
      await expect(hojaPago(page)).toBeVisible({ timeout: 30_000 });
      expect(await largo(page)).toBe(abierta);
      if (cerrar === 'X') await page.getByRole('button', { name: 'Cerrar' }).click();
      else await page.goBack();
      await expect(hojaPago(page)).toHaveCount(0);
      expect(page.url()).toBe(direccion);
    }
    // Cerrada la hoja, un solo «atrás» sale de la ficha.
    await page.goBack();
    await expect(page).not.toHaveURL(direccion);
  });

  test('⚠️ con la hoja del código encima, «atrás» cierra solo esa; la opción, el descuento y la casilla siguen', async ({ page }) => {
    const c = await montar(page, {
      condiciones: true,
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 93, descuento: 3, matricula: 0, total: 93 } }),
    });
    await page.route((u) => u.pathname === '/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ ok: true, descuento: 3 })));
    await abrirPago(page);
    const bono = page.locator('.opciones-pago [data-plan="plan-bono"]');
    await bono.click({ timeout: 30_000 });
    const casilla = page.getByRole('dialog').getByRole('checkbox');
    await casilla.check();
    const codigo = page.getByLabel('Código promocional');
    await page.locator('.reserva__campo').click();
    await expect(codigo).toBeVisible();
    await page.goBack();
    await expect(codigo).toHaveCount(0);
    await expect(bono.locator('input')).toBeChecked();
    await expect(casilla).toBeChecked();
    // Con el código puesto y el pago en marcha, «atrás» tampoco se lleva nada.
    await page.locator('.reserva__campo').click();
    await codigo.fill('VERANO');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(precio(page)).toHaveText('93 €');
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible();
    expect(c.checkout).toHaveLength(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-bono', codigoDescuento: 'VERANO', aceptaCondiciones: true });
  });

  test('⚠️ con el pago en curso «atrás» no cierra; al salir por «Ver mi reserva», un «atrás» vuelve a la ficha y otro sale', async ({ page }) => {
    let confirmada = false;
    await montar(page, { estado: () => ({ body: confirmada ? { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } : { estado: 'en_proceso' } }) });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await abrirPago(page);
    const direccion = page.url();
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    for (let i = 0; i < 2; i++) {
      await page.goBack();
      await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible();
      expect(page.url()).toBe(direccion);
    }
    confirmada = true;
    await adelantar(page, 2);
    await page.getByRole('link', { name: 'Ver mi reserva' }).click({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/mis-reservas/);
    await page.goBack();
    await expect(page).toHaveURL(direccion);
    await expect(hojaPago(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).not.toHaveURL(direccion);
  });

  test('recargar con la hoja abierta no deja una ficha repetida detrás', async ({ page }) => {
    await montar(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await abrirPago(page);
    await expect(hojaPago(page)).toBeVisible({ timeout: 30_000 });
    const direccion = page.url();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /^Reservar clase$/ }).first()).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => page.evaluate(() => !!(window.history.state as { hojaAbierta?: boolean } | null)?.hojaAbierta)).toBe(false);
    await page.goBack();
    await expect(page).not.toHaveURL(direccion);
  });

  test('elegir el bono: el cobro lleva ESE plan', async ({ page }) => {
    const c = await montar(page);
    await abrirPago(page);
    await page.locator('[role="dialog"] [data-plan="plan-bono"]').click({ timeout: 30_000 });
    await expect(precio(page)).toHaveText('96 €');
    await boton(page).click();
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-bono', sesionId: SESION_ID });
  });

  test('⚠️ la clase está llena para ella: el texto del servidor y NADA de pago', async ({ page }) => {
    const c = await montar(page, { opciones: () => ({ body: {
      pagosOnline: true, opciones: [], precioEspecial: false,
      rechazo: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.', posicionEspera: 1 },
    } }) });
    await abrirPago(page);
    await expect(page.getByText('Esta clase se acaba de llenar. No te hemos cobrado nada.')).toBeVisible({ timeout: 30_000 });
    expect(c.opciones.length, 'el servidor no llegó a preguntarse: el test no prueba nada').toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: /^Pagar y / })).toHaveCount(0);
    expect(c.checkout).toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
  });

  test('⚠️ con un impago que bloquea: se dice y se ofrece pagar lo pendiente, no la clase', async ({ page }) => {
    const c = await montar(page, { opciones: () => ({ body: {
      pagosOnline: true, opciones: [], rechazo: { codigo: 'impago', error: 'Tienes un pago pendiente con el estudio. No te hemos cobrado nada.' },
    } }) });
    await abrirPago(page);
    await expect(page.getByText(/Tienes un pago pendiente/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: 'Pagar lo pendiente' })).toHaveAttribute('href', /\/pagos$/);
    expect(c.opciones.length).toBeGreaterThan(0);
    expect(c.checkout).toHaveLength(0);
  });

  test('opciones-clase caído (500) o sin red: «inténtalo en un momento», sin cobro', async ({ page }) => {
    const c = await montar(page, { opciones: (n) => (n === 1 ? { status: 500, body: { error: 'detalle interno' } } : { abortar: true }) });
    await abrirPago(page);
    await expect(page.getByText(/Inténtalo en un momento: no se te ha cobrado nada/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('detalle interno')).toHaveCount(0);
    await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await expect(page.getByText(/Revisa tu conexión: no se te ha cobrado nada/)).toBeVisible({ timeout: 30_000 });
    expect(c.opciones.length).toBeGreaterThanOrEqual(2);
    expect(c.checkout).toHaveLength(0);
  });

  test('⚠️ se llena entre mirar y pagar: el cobro dice que no (409) y no se monta ningún pago', async ({ page }) => {
    const c = await montar(page, { checkout: () => ({ status: 409, body: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.' } }) });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Esta clase se acaba de llenar. No te hemos cobrado nada.')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout.length).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: /^Pagar / })).toHaveCount(0);
    expect(await confirmLlamadas(page)).toBe(0);
  });

  test('ya la había pagado y se está confirmando: no se le ofrece pagar otra vez, se espera su pago', async ({ page }) => {
    const c = await montar(page, {
      opciones: () => ({ body: { pagosOnline: true, pagoEnCurso: { pi: PI }, opciones: [] } }),
      estado: (n) => ({ body: n < 2 ? { estado: 'en_proceso' } : { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }),
    });
    await abrirPago(page);
    await expect(page.getByText('Pago en proceso. Confirmando tu plaza…')).toBeVisible({ timeout: 30_000 });
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    expect(c.checkout, 'ni un cobro nuevo').toHaveLength(0);
    expect(c.estado[0]).toContain(`pi=${PI}`);
  });

  test('⚠️ pagó y la clase se llenó mientras pagaba: lista de espera con su puesto y lo que tiene a su favor, sin ✓', async ({ page }) => {
    const c = await montar(page, { estado: () => ({ body: {
      estado: 'compensada',
      compensacion: { motivo: 'EN_ESPERA', enEspera: true, posicion: 1, bono: { nombre: 'Clase suelta', sesionesRestantes: 1, fechaFin: null }, estudioAvisado: true },
    } }) });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await adelantar(page, 1);
    await expect(page.getByText('Estás la 1.ª en la lista de espera')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Tienes 1 clase en Clase suelta/)).toBeVisible();
    await expect(page.getByText(/El estudio ya lo sabe/)).toBeVisible();
    await expect(page.getByTestId('reserva-pagada-confirmada')).toHaveCount(0);
    expect(c.estado.length).toBeGreaterThanOrEqual(1);
  });

  test('si la plaza tarda: «tu pago está hecho… no vuelvas a pagar», nunca ✓', async ({ page }) => {
    const c = await montar(page);
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    await adelantar(page, 8);
    await expect(page.getByText('Tu pago está hecho')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/no vuelvas a pagar/)).toBeVisible();
    await expect(page.getByTestId('reserva-pagada-confirmada')).toHaveCount(0);
    expect(c.estado.length).toBeGreaterThanOrEqual(2);
  });

  test('un rechazo del banco: su motivo, y ni se pregunta por la plaza', async ({ page }) => {
    const c = await montar(page, { confirm: 'card_error' });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
    expect(await confirmLlamadas(page)).toBe(1);
    expect(c.estado).toHaveLength(0);
    // Sigue en la misma pantalla, con la tarjeta puesta, y puede reintentar.
    await expect(page.getByTestId('tarjeta-en-reserva')).toBeVisible();
    await expect(boton(page)).toBeEnabled();
  });

  test('⚠️ se pierde la respuesta del pago y vuelve a pulsar: se pregunta por el cobro anterior, nunca otro', async ({ page }) => {
    const c = await montar(page, { confirm: 'reject' });
    await abrirPago(page);
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByTestId('fallo-pago')).toContainText('No sabemos si el pago se ha completado', { timeout: 15_000 });
    await page.evaluate(() => { (window as unknown as { __TENTARE_PI_ESTADO: string }).__TENTARE_PI_ESTADO = 'succeeded'; });
    await boton(page).click();
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(1);
    expect(await confirmLlamadas(page)).toBe(1);
  });
});

test('desde el horario (`?reservar=1`): directa a pagar y reservar, sin la hoja «Ver cómo venir»', async ({ page }) => {
  test.setTimeout(120_000);
  const c = await montar(page);
  await page.goto(`${base}/reservar/${SESION_ID}?reservar=1`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('dialog', { name: /^Pagar y reservar / })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('ver-como-venir')).toHaveCount(0);
  expect(c.opciones).toHaveLength(1);
  expect(c.checkout, 'abrir la pantalla no cobra').toHaveLength(0);
});
