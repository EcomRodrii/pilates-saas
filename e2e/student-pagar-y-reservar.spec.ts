import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SESION_ID, SOCIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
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
/** El estudio piloto (`lib/pilotos.ts`) es `studio-1`, y el id lo resuelve el SERVIDOR por el slug (`lib/studio-seo.ts`,
 *  solo en E2E): no basta con `estudio: 'studio-1'` en `montar`, hay que entrar por este slug. */
const basePiloto = `/portal/tentare-soporte`;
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
  /** La sala tiene mapa: tres reformers, el primero ya cogido. */
  plazas?: boolean;
  /** Ya tiene plaza en la clase (un horario que se quedó sin refrescar la seguiría ofreciendo). */
  reservada?: boolean;
} = {}) {
  await sembrarSociaLista(page);
  const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
  Object.assign(f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
  if (o.reservada) (f.socia as Record<string, unknown>).reservas = [{ id: 'res-ya', socioId: SOCIO_ID, sesionId: SESION_ID, estado: 'CONFIRMADA', creadoEn: '2026-08-01T09:00:00Z' }];
  if (o.plazas) {
    f.spots = [1, 2, 3].map((n) => ({ id: `sp-${n}`, studioId: STUDIO_ID, salaId: 'sala-1', nombre: `Reformer ${n}`, fila: 1, columna: n, activo: true }));
    const aforoReservas = [{ id: 'res-otra', sesion_id: SESION_ID, estado: 'CONFIRMADA', spot_id: 'sp-1' }];
    f.aforoReservas = aforoReservas;
    await page.route('**/api/public/aforo**', (r) => r.fulfill(json({ sesionIds: [SESION_ID], aforoReservas })));
  }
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
  // Sin nada con qué venir y pagable aquí, «Reservar ahora» abre directamente la pantalla de pagar (sin hoja en medio).
  await deLaFicha(page).click({ timeout: 45_000 });
}

/** El de la barra de la ficha, que abre la «Reserva» (y no cobra). */
const deLaFicha = (page: Page) => page.locator('.cta-flotante').getByRole('button', { name: /^Reservar ahora$/ }).first();
/** El que cobra: solo existe en el segundo paso de la «Reserva». */
const boton = (page: Page) => page.getByRole('dialog').getByRole('button', { name: /^(Reservar|Comprar) ahora/ });
/** El del primer paso: comprueba que está todo y enseña el resumen. No cobra. */
const continuar = (page: Page) => page.getByRole('button', { name: /^Continuar/ });
const alResumen = async (page: Page) => {
  await continuar(page).click({ timeout: 30_000 });
  await expect(page.getByTestId('pagar-clase-resumen')).toBeVisible();
  // Recién cambiado de paso no se toca nada: el segundo toque de un doble toque no puede pagar.
  await expect(page.locator('.pantalla-completa__quieta')).toHaveCount(0);
};
const pagar = async (page: Page) => { await alResumen(page); await boton(page).click({ timeout: 30_000 }); };
/** El desglose del paso que se está viendo (los dos lo llevan). */
const desglose = (page: Page) => page.locator('.pantalla-completa__cuerpo:not([inert]) .reserva__desglose');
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
    await expect(page.getByTestId('fila-tarjeta')).toBeVisible({ timeout: 30_000 });
    await expect(precio(page)).toHaveText('15,00 €');
    expect(c.checkout).toHaveLength(0);
    // «Continuar» enseña el resumen: la clase, el precio y el botón que sí cobra.
    await expect(boton(page), 'en el primer paso nada cobra').toHaveCount(0);
    await alResumen(page);
    await expect(page.getByTestId('pagar-clase-resumen')).toContainText('Total15,00 €');
    await page.waitForTimeout(600);
    expect(c.checkout, '«Continuar» no crea ningún cobro').toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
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
    await expect(desglose(page)).toContainText('−3,00 €');
    await expect(precio(page)).toHaveText('12,00 €');
    await pagar(page);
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
    await expect(page.getByRole('heading', { name: 'Elige tu membresía' })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(1);
    expect(apuntes, 'nada antes de pagar').toHaveLength(0);
    await expect(precio(page)).toHaveText('96,00 €');
    await alResumen(page);
    await page.getByRole('button', { name: 'Pagar y apuntarme' }).click({ timeout: 30_000 });
    // La compra es la de la tienda: sin la clase (no se retiene una plaza que no hay).
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-bono' });
    expect(c.checkout[0].sesionId).toBeUndefined();
    // Y dice para qué es: si empezó otro bono para esta espera, el servidor lo cierra antes de abrir este.
    expect(c.checkout[0]).toMatchObject({ esperaDeSesionId: SESION_ID });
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
      await expect(continuar(page)).toBeEnabled({ timeout: 30_000 });
      // En la misma pantalla y con las dos cerradas: se elige sin abrir nada.
      expect(await page.evaluate(() => (window as unknown as { __TENTARE_PAYMENT_OPTS: unknown }).__TENTARE_PAYMENT_OPTS))
        .toMatchObject({ layout: { type: 'accordion', defaultCollapsed: true }, wallets: { applePay: 'auto', googlePay: 'auto', link: 'never' } });
      await alResumen(page);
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
    await expect(page.locator('.opciones-pago [data-plan="plan-mes"] input')).toBeChecked();
  };
  const opcionesConCuota = () => ({ body: { ...OK_OPCIONES, opciones: [...OPCIONES, CUOTA_IGUAL] } });

  test('⚠️ de cuota a clase suelta: el formulario ya no pide guardar la tarjeta, y se cobra una vez', async ({ page }) => {
    await conApplePayDentro(page);
    const c = await montar(page, { opciones: opcionesConCuota });
    await abrirPago(page);
    await elegirCuota(page);
    // El selector sigue a la vista: se vuelve a la suelta sin salir de la hoja.
    await page.locator('.opciones-pago [data-plan="plan-suelta"]').click();
    await pagar(page);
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
    await alResumen(page);
    await page.getByRole('button', { name: /^Comprar ahora/ }).click({ timeout: 30_000 });
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-mes' });
    expect(await usoFuturoAlConfirmar(page)).toBe('off_session');
  });

  test('un rechazo técnico de Stripe se cuenta en español, sin su texto, y reintentar usa el mismo cobro', async ({ page }) => {
    const c = await montar(page, { confirm: 'integracion' });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByText('El pago no se ha completado. No te hemos cobrado nada.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('setup_future_usage')).toHaveCount(0);
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page)).toBe(2);
    // Vuelve a pasar por el servidor (que mira si la clase sigue teniendo sitio) y él devuelve el mismo cobro.
    expect(c.checkout).toHaveLength(2);
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_SECRETOS: string[] }).__TENTARE_CONFIRM_SECRETOS))
      .toEqual([`${PI}_secret_x`, `${PI}_secret_x`]);
  });

  test('⚠️ tarjeta rechazada, la clase se llena y vuelve a pulsar: se le dice y no se le cobra', async ({ page }) => {
    const c = await montar(page, {
      confirm: 'card_error',
      checkout: (n) => (n === 1
        ? { body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0 } }
        : { status: 409, body: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.' } }),
    });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
    // Con la otra tarjeta el banco diría que sí: lo único que lo para es haber preguntado antes.
    await page.evaluate(() => { (window as unknown as { __TENTARE_CONFIRM: string }).__TENTARE_CONFIRM = 'succeeded'; });
    await boton(page).click();
    await expect(page.getByText('Esta clase se acaba de llenar. No te hemos cobrado nada.')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(2);
    expect(await confirmLlamadas(page), 'el segundo intento no llega a Stripe').toBe(1);
    expect(c.estado).toHaveLength(0);
  });

  test('cuota mensual: se ofrece, dice que se renueva y el cobro va con ella', async ({ page }) => {
    const cuota = { tipo: 'cuota', planId: 'plan-mes', nombre: 'Mensual ilimitado', importe: 89, sesiones: 0, precioPorClase: 89, meses: 1, validezDias: null, quedanTrasEsta: 0 };
    const c = await montar(page, {
      opciones: () => ({ body: { ...OK_OPCIONES, opciones: [...OPCIONES, cuota] } }),
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 89, descuento: 0, matricula: 0, total: 89 } }),
    });
    await abrirPago(page);
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await expect(desglose(page)).toContainText('Se renueva sola: se cobra cada mes');
    await expect(precio(page)).toHaveText('89,00 €');
    await alResumen(page);
    // Antes de confirmar, junto al botón: lo de hoy (entero, aunque la tienda prorratee) y la renovación.
    await expect(page.getByTestId('cuota-condiciones')).toHaveText('Hoy pagas 89,00 €, la cuota completa. Se renueva y se cobra 89,00 € cada mes.');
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
    await pagar(page);
    await expect(page.getByTestId('fallo-pago')).toHaveText('No se ha completado el pago con Apple Pay. En este intento no te hemos cobrado nada.', { timeout: 15_000 });
    expect(c.checkout).toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
    // «‹» vuelve al primer paso: elige Tarjeta y paga, con un solo cobro.
    await page.getByRole('dialog').getByRole('button', { name: 'Volver' }).click();
    await expect(page.getByTestId('fila-tarjeta')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __TENTARE_ELEGIR: (t: string) => void }).__TENTARE_ELEGIR('card'));
    await pagar(page);
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    expect(c.checkout).toHaveLength(1);
    expect(await confirmLlamadas(page)).toBe(1);
  });

  test('Apple Pay: un toque desde la Reserva crea el cobro en el servidor y lo confirma con ESE importe', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    const c = await montar(page, {
      estudio: 'studio-1',
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0, total: 15 } }),
      estado: (n) => ({ body: n < 2 ? { estado: 'en_proceso' } : { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }),
    });
    await abrirPago(page, basePiloto);
    await aApplePay(page);
    await expect(page.getByTestId('cartera-elegida')).toBeVisible();
    await alResumen(page);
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

  test('el resumen dice con qué se paga y «Cambiar» vuelve a la tarjeta sin cobrar nada', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    const c = await montar(page, { estudio: 'studio-1' });
    await abrirPago(page, basePiloto);
    await aApplePay(page);
    // Evidencia visual en el artefacto de CI (datos inventados; el botón de cartera es el Stripe falso de las pruebas).
    const foto = async (nombre: string) => {
      for (const ancho of [390, 320]) {
        await page.setViewportSize({ width: ancho, height: 844 });
        await page.screenshot({ path: `test-results/seo-evidencia/reserva/${nombre}-${ancho}.png` });
      }
    };
    await page.getByTestId('cartera-elegida').scrollIntoViewIfNeeded();
    await foto('1-apple-pay-elegido');
    await alResumen(page);
    await foto('2-resumen-apple-pay');
    const resumen = page.getByTestId('metodo-resumen');
    await expect(resumen).toContainText('Apple Pay');
    await expect(boton(page)).toHaveCount(0);
    await resumen.getByRole('button', { name: 'Cambiar método de pago' }).click();
    await page.getByRole('button', { name: 'Tarjeta', exact: true }).click();
    await page.getByTestId('fila-tarjeta').scrollIntoViewIfNeeded();
    await foto('3-tarjeta-elegida');
    await alResumen(page);
    await foto('4-resumen-tarjeta');
    await expect(resumen).toContainText('Tarjeta añadida');
    await expect(boton(page)).toBeEnabled();
    expect(c.checkout).toHaveLength(0);
  });

  test('fuera del estudio piloto, el resumen queda como estaba', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    await montar(page);
    await abrirPago(page);
    await aApplePay(page);
    await expect(page.getByTestId('cartera-elegida')).toHaveCount(0);
    await alResumen(page);
    await expect(page.getByTestId('pago-expres')).toBeVisible();
    await expect(page.getByTestId('metodo-resumen')).toHaveCount(0);
  });

  // La petición del botón, también con el agente de la app nativa (WebView). El Stripe falso rechaza la disposición que
  // rechaza el de verdad; que Apple Pay salga en un iPhone no lo prueba ninguna simulación.
  for (const agente of ['', ' TentareApp']) {
    test(`botón oficial «reservar»: la disposición la acepta Stripe${agente ? ' (WebView de la app)' : ''}`, async ({ browser }) => {
      const base = test.info().project.use;
      const contexto = await browser.newContext({ baseURL: base.baseURL, ...(agente ? { userAgent: `Mozilla/5.0 (iPhone) AppleWebKit/605.1.15${agente}` } : {}) });
      const page = await contexto.newPage();
      await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
      await montar(page);
      await abrirPago(page);
      await aApplePay(page);
      type Opciones = { layout: { maxRows: number; overflow: string }; paymentMethodOrder: string[]; buttonType: unknown; paymentMethods: Record<string, string> };
      const pedidas = await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_OPCIONES: Opciones[] }).__TENTARE_EXPRESS_OPCIONES.at(-1)!);
      expect(pedidas.layout).toMatchObject({ maxRows: 1, overflow: 'auto' });
      // Con las dos carteras, la principal es la que nombra la pantalla.
      expect(pedidas.paymentMethodOrder).toEqual(['apple_pay', 'google_pay']);
      expect(pedidas.buttonType).toEqual({ applePay: 'book', googlePay: 'book' });
      expect(pedidas.paymentMethods).toMatchObject({ applePay: 'always', googlePay: 'auto', link: 'never', paypal: 'never' });
      await contexto.close();
    });
  }

  test('con Apple Pay y Google Pay a la vez, la pantalla nombra Apple Pay, que va primero en el botón', async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_EXPRESS: true, __TENTARE_EXPRESS_GOOGLE: true }); });
    await montar(page, { estudio: 'studio-1' });
    await abrirPago(page, basePiloto);
    await aApplePay(page);
    await alResumen(page);
    await expect(page.getByTestId('metodo-resumen')).toContainText('Apple Pay');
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
      await expect(page.getByTestId('fila-tarjeta')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('button', { name: 'Apple Pay', exact: true })).toHaveCount(0);
      await alResumen(page);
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
      await expect(page.getByTestId('fila-tarjeta')).toBeVisible({ timeout: 30_000 });
      const titulo = page.getByRole('heading', { name: 'Método de pago' });
      for (let i = 0; i < 8; i++) await titulo.click();
      const cuadro = page.getByTestId('diagnostico-applepay');
      if (!autorizado) return void (await expect(cuadro).toHaveCount(0));
      await expect(cuadro).toContainText('Aviso «listo»: Apple Pay no · Google Pay no');
      await expect(cuadro).toContainText('Cuenta de Stripe: acct_…');
      await expect(cuadro).not.toContainText(/acct_[A-Za-z0-9]{5,}/);
    });
  }

  for (const cobrado of [true, false]) {
    test(`Apple Pay: Stripe falla al confirmar y el cobro ${cobrado ? 'SÍ se hizo: sigue con su plaza' : 'no consta: no se afirma nada'}`, async ({ page }) => {
      await page.addInitScript((si) => { Object.assign(window, { __TENTARE_EXPRESS: true, __TENTARE_CONFIRM: 'reject', ...(si ? { __TENTARE_PI_ESTADO: 'succeeded' } : {}) }); }, cobrado);
      const c = await montar(page, {
        checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0, total: 15 } }),
        estado: () => ({ body: { estado: 'en_proceso' } }),
      });
      await abrirPago(page);
      await aApplePay(page);
      await alResumen(page);
      await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_PAGAR: () => boolean }).__TENTARE_EXPRESS_PAGAR());
      if (cobrado) await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
      else await expect(page.getByTestId('fallo-pago')).toContainText('No sabemos si el pago se ha completado', { timeout: 15_000 });
      await expect(page.getByText(/no te hemos cobrado/i)).toHaveCount(0);
      expect([c.checkout.length, await confirmLlamadas(page)], 'un solo cobro y una sola confirmación').toEqual([1, 1]);
    });
  }

  test('Apple Pay: si el servidor cobraría otro total, no se confirma nada y se enseña el suyo', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    await montar(page, {
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 20, total: 35 } }),
    });
    await abrirPago(page);
    await aApplePay(page);
    await alResumen(page);
    await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_PAGAR: () => boolean }).__TENTARE_EXPRESS_PAGAR());
    await expect(page.getByTestId('total-cambiado')).toContainText('El total final es 35,00 €', { timeout: 15_000 });
    await expect(precio(page)).toHaveText('35,00 €');
    await expect(desglose(page)).toContainText('Matrícula');
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_EXPRESS_FALLOS?: number }).__TENTARE_EXPRESS_FALLOS ?? 0)).toBe(1);
    expect(await confirmLlamadas(page), 'no se confirma un cargo distinto del que vio').toBe(0);
  });

  test('la matrícula prevista se suma al total antes de pagar (y al importe de Apple Pay)', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __TENTARE_EXPRESS: boolean }).__TENTARE_EXPRESS = true; });
    await montar(page, {
      opciones: () => ({ body: { ...OK_OPCIONES, opciones: [{ ...OPCIONES[0], matricula: 20 }, OPCIONES[1]] } }),
    });
    await abrirPago(page);
    await expect(desglose(page)).toContainText('Matrícula', { timeout: 30_000 });
    await expect(precio(page)).toHaveText('35,00 €');
    await aApplePay(page);
    await alResumen(page);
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
    await pagar(page);
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0].codigoDescuento).toBeUndefined();
  });

  test('⚠️ el servidor cobraría más (matrícula): con tarjeta tampoco se confirma; se enseña su total y se vuelve a pulsar', async ({ page }) => {
    const c = await montar(page, { checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 10, total: 25 } }) });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByTestId('total-cambiado')).toContainText('El total final es 25,00 €', { timeout: 30_000 });
    await expect(precio(page)).toHaveText('25,00 €');
    expect(await confirmLlamadas(page), 'nunca un cargo distinto del que se veía').toBe(0);
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page), { timeout: 15_000 }).toBe(1);
    // Pasa otra vez por el servidor, que devuelve el mismo cobro: no hay otro.
    expect(c.checkout).toHaveLength(2);
    expect(await page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_SECRETOS: string[] }).__TENTARE_CONFIRM_SECRETOS)).toEqual([`${PI}_secret_x`]);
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
      await deLaFicha(page).click();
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

  test('⚠️ con la hoja del código encima, «atrás» cierra solo esa; la opción, el descuento y los acuerdos aceptados siguen', async ({ page }) => {
    const c = await montar(page, {
      condiciones: true,
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 93, descuento: 3, matricula: 0, total: 93 } }),
    });
    await page.route((u) => u.pathname === '/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ ok: true, descuento: 3 })));
    await abrirPago(page);
    const bono = page.locator('.opciones-pago [data-plan="plan-bono"]');
    await bono.click({ timeout: 30_000 });
    const acuerdos = page.getByRole('button', { name: /Revisar y aceptar los acuerdos/ });
    await acuerdos.click();
    await page.getByRole('dialog', { name: 'Acuerdos' }).getByRole('button', { name: 'Aceptar' }).click();
    await expect(acuerdos).toContainText('Hecho');
    const codigo = page.getByLabel('Código promocional');
    await page.locator('.reserva__campo').click();
    await expect(codigo).toBeVisible();
    await page.goBack();
    await expect(codigo).toHaveCount(0);
    await expect(bono.locator('input')).toBeChecked();
    await expect(acuerdos).toContainText('Hecho');
    // Con el código puesto y el pago en marcha, «atrás» tampoco se lleva nada.
    await page.locator('.reserva__campo').click();
    await codigo.fill('VERANO');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(precio(page)).toHaveText('93,00 €');
    await pagar(page);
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
    await pagar(page);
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
    await expect(deLaFicha(page)).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => page.evaluate(() => !!(window.history.state as { hojaAbierta?: boolean } | null)?.hojaAbierta)).toBe(false);
    await page.goBack();
    await expect(page).not.toHaveURL(direccion);
  });

  test('elegir el bono: el cobro lleva ESE plan', async ({ page }) => {
    const c = await montar(page);
    await abrirPago(page);
    await page.locator('[role="dialog"] [data-plan="plan-bono"]').click({ timeout: 30_000 });
    await expect(precio(page)).toHaveText('96,00 €');
    await pagar(page);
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
    await expect(page.getByText(/Inténtalo en un momento: en este intento no se te ha cobrado nada/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('detalle interno')).toHaveCount(0);
    await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await expect(page.getByText(/Revisa tu conexión: en este intento no se te ha cobrado nada/)).toBeVisible({ timeout: 30_000 });
    expect(c.opciones.length).toBeGreaterThanOrEqual(2);
    expect(c.checkout).toHaveLength(0);
  });

  test('⚠️ se llena entre mirar y pagar: el cobro dice que no (409) y no se monta ningún pago', async ({ page }) => {
    const c = await montar(page, { checkout: () => ({ status: 409, body: { codigo: 'llena-con-espera', error: 'Esta clase se acaba de llenar. No te hemos cobrado nada.' } }) });
    await abrirPago(page);
    await pagar(page);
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
    await pagar(page);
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
    await pagar(page);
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
    await pagar(page);
    await expect(page.getByText(/Tu tarjeta no tiene fondos suficientes/)).toBeVisible({ timeout: 15_000 });
    expect(await confirmLlamadas(page)).toBe(1);
    expect(c.estado).toHaveLength(0);
    // Sigue en el resumen, con la tarjeta puesta, y puede reintentar o volver a cambiarla.
    await expect(boton(page)).toBeEnabled();
    await page.getByRole('dialog').getByRole('button', { name: 'Volver' }).click();
    await expect(page.getByTestId('fila-tarjeta')).toContainText('Hecho');
    await expect(continuar(page)).toBeEnabled();
  });

  const sinReserva = async (page: Page) => {
    await expect(page.getByTestId('reserva-pagada-confirmada')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Reservada/ })).toHaveCount(0);
  };
  const secretos = (page: Page) => page.evaluate(() => (window as unknown as { __TENTARE_CONFIRM_SECRETOS?: string[] }).__TENTARE_CONFIRM_SECRETOS ?? []);

  test('⚠️ 3DS rechazado: sin ✓, y reintentar paga el MISMO cobro', async ({ page }) => {
    const c = await montar(page, { confirm: '3ds-rechazado' });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByTestId('fallo-pago')).toBeVisible({ timeout: 15_000 });
    await sinReserva(page);
    expect(c.estado, 'no se pregunta por una plaza que no se ha pagado').toHaveLength(0);
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page)).toBe(2);
    expect(await secretos(page)).toEqual([`${PI}_secret_x`, `${PI}_secret_x`]);
    await sinReserva(page);
  });

  test('⚠️ 3DS abandonado: sin ✓, y al volver a pulsar retoma ese cobro aunque el servidor diga «pago a medias»', async ({ page }) => {
    const c = await montar(page, {
      confirm: '3ds-abandonado',
      checkout: (n) => (n === 1
        ? { body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0 } }
        : { status: 409, body: { error: 'Tienes un pago a medias.', codigo: 'pago-a-medias' } }),
    });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByTestId('fallo-pago')).toContainText('El pago no se ha completado. No te hemos cobrado nada.', { timeout: 15_000 });
    await sinReserva(page);
    await page.evaluate(() => { (window as unknown as { __TENTARE_PI_ESTADO: string }).__TENTARE_PI_ESTADO = 'requires_action'; });
    await boton(page).click();
    await expect.poll(() => confirmLlamadas(page)).toBe(2);
    expect(await secretos(page)).toEqual([`${PI}_secret_x`, `${PI}_secret_x`]);
    expect(c.checkout).toHaveLength(2);
    expect(c.estado).toHaveLength(0);
    await sinReserva(page);
  });

  for (const [tipo, cuerpo] of [
    ['compensada', { estado: 'compensada', compensacion: { motivo: 'SIN_PLAZA', enEspera: false, posicion: null, bono: null, estudioAvisado: true } }],
    ['fallida', { estado: 'fallida' }],
  ] as const) {
    test(`⚠️ pago hecho pero sin plaza (${tipo}): lo dice, sin ✓ y sin prometer una devolución`, async ({ page }) => {
      await montar(page, { estado: () => ({ body: cuerpo }) });
      await abrirPago(page);
      await pagar(page);
      await adelantar(page, 1);
      const aviso = page.getByTestId(`pago-clase-${tipo}`);
      await expect(aviso).toContainText('Pago hecho, pero sin plaza', { timeout: 20_000 });
      await sinReserva(page);
      await expect(page.getByRole('dialog')).not.toContainText(/devolv|devoluci|reembols/i);
      expect(await confirmLlamadas(page)).toBe(1);
    });
  }

  test('Android con solo Google Pay: se ofrece y se nombra, y puede volver a la tarjeta sin cobrar', async ({ browser }) => {
    const info = test.info().project.use;
    const contexto = await browser.newContext({
      baseURL: info.baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
    });
    const page = await contexto.newPage();
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_EXPRESS: true, __TENTARE_EXPRESS_SOLO_GOOGLE: true }); });
    // Lo que comprueba del resumen solo está en el estudio piloto (`lib/pilotos.ts`).
    const c = await montar(page, { estudio: 'studio-1' });
    await abrirPago(page, basePiloto);
    await page.getByRole('button', { name: 'Google Pay', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Apple Pay', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('cartera-elegida')).toHaveText('Pagas con Google Pay en el último paso, sin escribir la tarjeta.');
    await alResumen(page);
    const resumen = page.getByTestId('metodo-resumen');
    await expect(resumen).toContainText('Google Pay');
    await expect(page.getByTestId('pago-expres')).toBeVisible();
    await resumen.getByRole('button', { name: 'Cambiar método de pago' }).click();
    await page.getByRole('button', { name: 'Tarjeta', exact: true }).click();
    await alResumen(page);
    await expect(resumen).toContainText('Tarjeta añadida');
    await expect(boton(page)).toBeEnabled();
    expect(c.checkout).toHaveLength(0);
    await contexto.close();
  });

  test('⚠️ se pierde la respuesta del pago y vuelve a pulsar: se pregunta por el cobro anterior, nunca otro', async ({ page }) => {
    const c = await montar(page, { confirm: 'reject' });
    await abrirPago(page);
    await pagar(page);
    await expect(page.getByTestId('fallo-pago')).toContainText('No sabemos si el pago se ha completado', { timeout: 15_000 });
    await page.evaluate(() => { (window as unknown as { __TENTARE_PI_ESTADO: string }).__TENTARE_PI_ESTADO = 'succeeded'; });
    await boton(page).click();
    await expect(page.getByText('Pago hecho. Confirmando tu plaza…')).toBeVisible({ timeout: 15_000 });
    expect(c.checkout).toHaveLength(1);
    expect(await confirmLlamadas(page)).toBe(1);
  });
});

// «Si esa clase es clase fija, poder activarla» (encargo del 29-dic-2026): también al comprar la cuota que la permite.
test.describe('la «Reserva» de una clase que se repite', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const CUOTA = { tipo: 'cuota', planId: 'plan-mes', nombre: 'Mensual ilimitado', importe: 89, sesiones: null, precioPorClase: null, meses: 1, validezDias: null };

  const HORA = '12:00';

  async function conFranja(page: Page, o: { fija?: boolean; reparte?: boolean } = {}) {
    const c = await montar(page, {
      opciones: () => ({ body: { ...OK_OPCIONES, opciones: [...OPCIONES, CUOTA] } }),
      checkout: () => ({ body: { clientSecret: `${PI}_secret_x`, importe: 89, descuento: 0, matricula: 0, total: 89 } }),
      estado: () => ({ body: { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' } } }),
    });
    if (o.reparte) {
      const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
      Object.assign(f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
      f.planesTarifa = [SUELTA, { ...BONO, id: 'plan-mes', nombre: 'Mensual ilimitado', tipo: 'MENSUAL', sesiones: null, precio: 89, repartoSesiones: [{ id: 'g1', sesiones: 4, tipos: [] }], plazaFijaConReparto: false }];
      await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
    }
    // En la hora del estudio (Madrid): la clase del fixture son las 10:00 UTC.
    await page.route('**/api/public/clases-fijas', (r) => r.fulfill(json({ ofertas: [], pedidas: [], sueltas: o.fija === false ? [] : [{
      serieId: 'serie-1', diaSemana: 3, hora: HORA, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1',
      tipo: 'Reformer', sala: 'Sala 1', instructora: null, logoUrl: null, color: null, proximaSesionId: SESION_ID, ultimaFecha: '2026-12-30',
    }] })));
    const plazaFija: Record<string, unknown>[] = [];
    await page.route('**/api/public/plaza-fija', (r) => {
      const cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      plazaFija.push(cuerpo);
      return r.fulfill(json(cuerpo.accion === 'previsualizar'
        ? { plan: { fechas: [], resumen: { confirmadas: 0, pendientes: 0, sinPlaza: 0 }, avisoCuota: null }, aprobacion: 'ESTUDIO', grupo: { ocupadas: 0, tope: null } }
        : { ok: true, solicitudId: 'spf-9' }));
    });
    return { c, plazaFija };
  }
  const interruptor = (page: Page) => page.getByTestId('clase-fija-en-la-reserva-interruptor');

  test('con una clase suelta: dice que hace falta una cuota y lleva a elegirla, sin interruptor', async ({ page }) => {
    const { plazaFija } = await conFranja(page);
    await abrirPago(page);
    await alResumen(page);
    const caja = page.getByTestId('clase-fija-en-la-reserva');
    await expect(caja).toContainText('Con una cuota que incluya esta clase');
    await expect(interruptor(page)).toHaveCount(0);
    await caja.getByRole('button', { name: 'Ver las membresías' }).click();
    await expect(continuar(page)).toBeVisible();
    expect(plazaFija).toHaveLength(0);
  });

  test('⚠️ con la cuota: se marca, no se pide nada antes de pagar, y con la plaza confirmada se abre para activarla', async ({ page }) => {
    const { c, plazaFija } = await conFranja(page);
    await abrirPago(page);
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await alResumen(page);
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('clase-fija-en-la-reserva')).toContainText(`Los miércoles a las ${HORA}, reservada cada semana`);
    await interruptor(page).click();
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
    // Marcarla no es tenerla: ni petición ni vista previa hasta que exista la cuota que la paga.
    await page.waitForTimeout(500);
    expect(plazaFija).toHaveLength(0);
    // Lo que verá la ficha tras pagar: su cuota, ya activa.
    const f = fixtureSociaLista() as unknown as Record<string, Record<string, unknown> | unknown[]>;
    Object.assign(f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
    f.planesTarifa = [{ ...BONO, id: 'plan-mes', nombre: 'Mensual ilimitado', tipo: 'MENSUAL', sesiones: null, precio: 89 }];
    (f.socia as Record<string, unknown>).suscripciones = [{ id: 'sus-mes', socioId: SOCIO_ID, planId: 'plan-mes', estado: 'ACTIVA', sesionesRestantes: null, fechaInicio: '2026-08-12', fechaFin: null }];
    await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
    await page.getByRole('button', { name: /^Comprar ahora/ }).click();
    await adelantar(page, 2);
    await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
    // Pagada la cuota, se abre sola la hoja de siempre con sus fechas: activarla sigue siendo su toque.
    const hoja = page.getByTestId('auto-reservable-hoja');
    await expect(hoja).toBeVisible({ timeout: 20_000 });
    expect(plazaFija.filter((p) => p.accion !== 'previsualizar'), 'nada se pide sin su toque').toHaveLength(0);
    await hoja.getByRole('button', { name: 'Hacerla mi clase fija' }).click();
    await expect.poll(() => plazaFija.filter((p) => p.accion !== 'previsualizar').length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout, 'un solo cobro').toHaveLength(1);
  });

  test('una cuota que reparte las clases por actividad y no la permite no promete clase fija', async ({ page }) => {
    await conFranja(page, { reparte: true });
    await abrirPago(page);
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await alResumen(page);
    await expect(page.getByTestId('clase-fija-en-la-reserva')).toContainText('Esta cuota no permite hacerla tu clase fija');
    await expect(interruptor(page)).toHaveCount(0);
  });

  test('si la clase no se repite, no se habla de clase fija', async ({ page }) => {
    await conFranja(page, { fija: false });
    await abrirPago(page);
    await page.locator('.opciones-pago [data-plan="plan-mes"]').click({ timeout: 30_000 });
    await alResumen(page);
    await page.waitForTimeout(500);
    await expect(page.getByTestId('clase-fija-en-la-reserva')).toHaveCount(0);
  });
});

test.describe('los acuerdos firmados, dentro de la «Reserva»', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

  for (const falla of [false, true]) test(falla ? '⚠️ si el servidor no guarda la firma, siguen pendientes y no se puede pagar' : 'se firman antes de pagar, en su hoja, y vuelven con su ✓', async ({ page }) => {
    const c = await montar(page, { condiciones: true });
    const firmas: unknown[] = [];
    await page.route('**/api/public/firma-acuerdos**', (r) => {
      if (r.request().method() === 'GET') return r.fulfill(json({ activa: true, modo: 'una_vez', texto: 'Declaro que puedo hacer ejercicio.', hash: 'a'.repeat(64), necesita: true }));
      firmas.push(r.request().postDataJSON());
      return r.fulfill(falla ? json({ error: 'No hemos podido registrar tu firma. Inténtalo de nuevo.' }, 500) : json({ activa: true, modo: 'una_vez', texto: null, hash: 'a'.repeat(64), necesita: false }));
    });
    await abrirPago(page);
    const fila = page.getByRole('button', { name: /Revisar y aceptar los acuerdos/ });
    await expect(page.getByTestId('fila-tarjeta')).toContainText('Hecho', { timeout: 30_000 });
    await expect(continuar(page)).toBeDisabled();
    await fila.click();
    const hoja = page.getByRole('dialog', { name: 'Acuerdos' });
    await expect(hoja).toContainText('Declaro que puedo hacer ejercicio.');
    await expect(hoja).toContainText('Condiciones de prueba.');
    const firmar = hoja.getByRole('button', { name: 'Firmar y aceptar' });
    await expect(firmar).toBeDisabled();
    const lienzo = hoja.getByTestId('firma-lienzo');
    await lienzo.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const caja = (await lienzo.boundingBox())!;
    await page.mouse.move(caja.x + 30, caja.y + 60);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(caja.x + 30 + i * 18, caja.y + 60 + (i % 2 ? -30 : 24), { steps: 3 });
    await page.mouse.up();
    await firmar.click();
    await expect.poll(() => firmas.length, { timeout: 15_000 }).toBe(1);
    if (falla) {
      await expect(hoja.getByRole('alert')).toContainText('No hemos podido registrar tu firma');
      await page.keyboard.press('Escape');
      await expect(fila).not.toContainText('Hecho');
      await expect(continuar(page)).toBeDisabled();
      expect(c.checkout).toHaveLength(0);
      return;
    }
    await expect(hoja).toHaveCount(0);
    await expect(fila).toContainText('Hecho');
    await pagar(page);
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0]).toMatchObject({ aceptaCondiciones: true });
  });
});

test('desde el horario (`?reservar=1`): directa a pagar y reservar, sin la hoja «Ver cómo venir»', async ({ page }) => {
  test.setTimeout(120_000);
  const c = await montar(page);
  await page.goto(`${base}/reservar/${SESION_ID}?reservar=1`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('dialog', { name: /^Pagar y reservar / })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('ver-como-venir')).toHaveCount(0);
  // La «Reserva» se abre cargando: la petición sale con ella ya a la vista.
  await expect(continuar(page)).toBeEnabled({ timeout: 30_000 });
  expect(c.opciones).toHaveLength(1);
  expect(c.checkout, 'abrir la pantalla no cobra').toHaveLength(0);
});

// Al llegar desde el horario se limpia `?reservar=1`. Hacerlo NAVEGANDO le pedía la pantalla al servidor con la «Reserva»
// ya abierta: si entre medias se había publicado otra versión de la app, Next recargaba el documento entero (blanco) y,
// con la URL ya limpia, la «Reserva» no volvía a salir.
test('⚠️ se publica otra versión con la «Reserva» recién abierta: ni recarga ni la cierra, y la dirección queda limpia', async ({ page }) => {
  test.setTimeout(120_000);
  await montar(page);
  let documentos = 0, otraVersion = false;
  const navegaciones: string[] = [];
  page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documentos += 1; });
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && f.url().includes('reservar=1')) otraVersion = true; });
  await page.route((u) => u.searchParams.has('_rsc'), async (r) => {
    const h = r.request().headers();
    if (!otraVersion) return r.continue();
    if (!h['next-router-prefetch'] && !h['next-router-segment-prefetch']) navegaciones.push(new URL(r.request().url()).pathname);
    const resp = await r.fetch();
    return r.fulfill({ response: resp, headers: { ...resp.headers(), 'x-nextjs-deployment-id': 'otra-version' } });
  });
  await page.goto(`${base}/reservar`, { waitUntil: 'domcontentloaded' });
  await page.locator(`[data-testid="fila-horario"][data-clase="${SESION_ID}"]`).getByRole('link', { name: /Reservar ahora/ }).click({ timeout: 45_000 });
  const reserva = page.getByRole('dialog', { name: /^Pagar y reservar / });
  await expect(reserva).toBeVisible({ timeout: 45_000 });
  expect(otraVersion, 'ha llegado por el enlace del horario: si no, esta prueba no prueba nada').toBe(true);
  await expect(continuar(page)).toBeEnabled({ timeout: 30_000 });
  await expect(page).toHaveURL(new RegExp(`/reservar/${SESION_ID}$`));
  await page.waitForTimeout(1_500);
  await expect(reserva).toBeVisible();
  expect(navegaciones, 'limpiar la dirección no pide la pantalla otra vez').toEqual([]);
  expect(documentos, 'el documento solo se ha cargado una vez').toBe(1);
});

test.describe('la «Reserva» directa y su tarjeta: sin callejones', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

  test('directa y ya la tiene reservada: se ve la ficha, nunca un «cargando» sin final', async ({ page }) => {
    const c = await montar(page, { reservada: true });
    await page.goto(`${base}/reservar/${SESION_ID}?reservar=1`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.ficha:not(.ficha--espera)')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('reserva-cargando')).toHaveCount(0);
    expect(c.checkout).toHaveLength(0);
  });

  test('desde el horario, la ✕ devuelve al horario de una vez', async ({ page }) => {
    await montar(page);
    await page.goto(`${base}/reservar`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((u) => window.history.pushState(null, '', u), `${base}/reservar`);
    const atajo = page.locator(`a[href*="${SESION_ID}?reservar=1"]`).first();
    await atajo.click({ timeout: 60_000 });
    const hoja = page.getByRole('dialog', { name: /^Pagar y reservar / });
    await expect(hoja).toBeVisible({ timeout: 45_000 });
    await hoja.getByRole('button', { name: 'Cerrar' }).first().click();
    await expect(page).toHaveURL(new RegExp(`${base}/reservar$`), { timeout: 15_000 });
    await expect(page.getByRole('dialog', { name: /^Pagar y reservar / })).toHaveCount(0);
  });

  test('sin la tarjeta puesta, no se pasa al resumen: marca lo que falta', async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_TARJETA: 'incompleta' }); });
    const c = await montar(page);
    await abrirPago(page);
    await expect(page.getByTestId('fila-tarjeta')).toBeVisible({ timeout: 30_000 });
    await expect(continuar(page)).toBeDisabled();
    const falta = page.locator('[data-pide="tarjeta"][data-falta]');
    await expect(async () => {
      await page.locator('.reserva__pagar').click({ force: true });
      await expect(falta).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    expect(c.checkout, 'sin tarjeta no se crea ningún cobro').toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
  });

  test('⚠️ del resumen se vuelve sin perder nada: «‹», «atrás» y la tarjeta escrita sigue puesta', async ({ page }) => {
    const c = await montar(page, { condiciones: true });
    await abrirPago(page);
    // El formulario de Stripe es UN nodo que no se puede desmontar: con él se iría lo escrito.
    const nodo = page.getByTestId('tarjeta-en-reserva');
    await page.getByTestId('fila-tarjeta').waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: /Revisar y aceptar los acuerdos/ }).click();
    await page.getByRole('dialog', { name: 'Acuerdos' }).getByRole('button', { name: 'Aceptar' }).click();
    await page.locator('.opciones-pago [data-plan="plan-bono"]').click();
    await nodo.evaluate((n) => { (n as HTMLElement).dataset.marcaDelTest = 'la-misma'; });
    const direccion = page.url();

    for (const volver of ['‹', 'atrás'] as const) {
      await alResumen(page);
      // El primer paso queda fuera del alcance del teclado y del lector mientras se ve el resumen.
      await expect(page.locator('.pantalla-completa__cuerpo').first()).toHaveAttribute('inert', '');
      if (volver === '‹') await page.getByRole('dialog').getByRole('button', { name: 'Volver' }).click();
      else await page.goBack();
      await expect(continuar(page)).toBeVisible();
      expect(page.url()).toBe(direccion);
      await expect(nodo).toHaveAttribute('data-marca-del-test', 'la-misma');
      await expect(page.locator('.opciones-pago [data-plan="plan-bono"] input')).toBeChecked();
      await expect(page.getByTestId('fila-tarjeta')).toContainText('Hecho');
      await expect(page.getByRole('button', { name: /Revisar y aceptar los acuerdos/ })).toContainText('Hecho');
    }
    await pagar(page);
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-bono', aceptaCondiciones: true });
  });

  test('⚠️ un doble toque en «Continuar» no cobra: el segundo cae donde aparece el botón que paga', async ({ page }) => {
    const c = await montar(page);
    await abrirPago(page);
    await expect(continuar(page)).toBeEnabled({ timeout: 30_000 });
    const caja = (await continuar(page).boundingBox())!;
    const [x, y] = [caja.x + caja.width / 2, caja.y + caja.height / 2];
    // Dos toques de verdad, separados como los de un dedo.
    await page.mouse.click(x, y);
    await page.waitForTimeout(120);
    await page.mouse.click(x, y);
    await expect(page.getByTestId('pagar-clase-resumen')).toBeVisible();
    await page.waitForTimeout(900);
    expect(c.checkout, 'nada se cobra sin ver el resumen').toHaveLength(0);
    expect(await confirmLlamadas(page)).toBe(0);
    await expect(page.getByRole('dialog', { name: /^Pagar y reservar/ })).toBeVisible();
    await boton(page).click();
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
  });

  test('la ✕ del resumen cierra la «Reserva» de una vez y deja en la ficha; un doble toque en «‹» no la cierra', async ({ page }) => {
    const c = await montar(page);
    await abrirPago(page);
    const direccion = page.url();
    await alResumen(page);
    const hoja = page.getByRole('dialog', { name: /^Pagar y reservar/ });
    const caja = (await hoja.getByRole('button', { name: 'Volver' }).boundingBox())!;
    await expect(boton(page)).toBeEnabled();
    await page.waitForTimeout(500);
    await page.mouse.click(caja.x + 20, caja.y + 20);
    await page.waitForTimeout(120);
    await page.mouse.click(caja.x + 20, caja.y + 20);
    await page.waitForTimeout(600);
    await expect(hoja).toBeVisible();
    await alResumen(page);
    await hoja.getByRole('button', { name: 'Cerrar' }).click();
    await expect(hoja).toHaveCount(0);
    await expect(deLaFicha(page)).toBeVisible();
    expect(page.url()).toBe(direccion);
    expect(c.checkout).toHaveLength(0);
  });

  test('un código que deja menos de 0,50 € lo dice, en vez de apagar el botón sin motivo', async ({ page }) => {
    await montar(page);
    await page.route('**/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ ok: true, descuento: 14.8 })));
    await abrirPago(page);
    await page.getByRole('button', { name: 'Código promocional' }).click({ timeout: 30_000 });
    await page.getByRole('textbox', { name: 'Código promocional' }).fill('CASI');
    await page.getByRole('dialog').last().getByRole('button', { name: /Aplicar/ }).click();
    await expect(page.getByTestId('codigo-bajo-minimo')).toContainText('no se puede pagar menos de 0,50 €');
    await page.getByRole('button', { name: 'Quitar código' }).click();
    await expect(continuar(page)).toBeEnabled({ timeout: 30_000 });
  });

  test('sin aceptar los acuerdos no se pasa al resumen: los marca y no cobra', async ({ page }) => {
    const c = await montar(page, { condiciones: true });
    await abrirPago(page);
    await expect(page.getByTestId('fila-tarjeta')).toContainText('Hecho', { timeout: 30_000 });
    await expect(continuar(page)).toBeDisabled();
    await page.locator('.reserva__pagar').click({ force: true });
    await expect(page.locator('[data-pide="acuerdos"][data-falta]')).toBeVisible();
    await expect(page.getByTestId('pagar-clase-resumen')).not.toBeInViewport();
    expect(c.checkout).toHaveLength(0);
  });

  test('muchas membresías: cinco a la vista y «Ver todo» despliega el resto, sin perder la elegida', async ({ page }) => {
    const muchas = Array.from({ length: 8 }, (_, i) => ({ ...OPCIONES[1], planId: `plan-${i}`, nombre: `Bono ${i + 1}`, importe: 20 + i }));
    await montar(page, { opciones: () => ({ body: { ...OK_OPCIONES, opciones: muchas } }) });
    await abrirPago(page);
    await expect(page.getByRole('radio')).toHaveCount(5, { timeout: 30_000 });
    await page.getByRole('button', { name: /^Ver todo/ }).click();
    await expect(page.getByRole('radio')).toHaveCount(8);
    await page.locator('.opciones-pago [data-plan="plan-7"]').click();
    await expect(precio(page)).toHaveText('27,00 €');
    await expect(desglose(page)).toContainText('Bono 8');
  });

  test('ninguna membresía sale marcada: se compra la clase, con su nombre, y la suelta es la última píldora', async ({ page }) => {
    await montar(page);
    await abrirPago(page);
    const pildoras = page.locator('.opciones-pago label');
    await expect(pildoras).toHaveCount(2, { timeout: 30_000 });
    await expect(pildoras.last()).toHaveAttribute('data-plan', 'plan-suelta');
    await expect(page.locator('.opciones-pago [data-elegida]')).toHaveCount(0);
    await expect(desglose(page)).toContainText('Reformer x1');
    await pildoras.first().click();
    await expect(page.locator('.opciones-pago [data-elegida]')).toHaveAttribute('data-plan', 'plan-bono');
    await expect(desglose(page)).toContainText('Bono 8 sesiones x1');
    await pildoras.last().click();
    await expect(page.locator('.opciones-pago [data-elegida]')).toHaveAttribute('data-plan', 'plan-suelta');
    await expect(precio(page)).toHaveText('15,00 €');
  });

  test('sala con mapa: la plaza se elige en el resumen, hace falta para pagar y viaja con el cobro', async ({ page }) => {
    const c = await montar(page, { plazas: true });
    await abrirPago(page);
    await alResumen(page);
    const plaza = page.getByTestId('plaza-en-la-reserva');
    await expect(plaza.getByRole('button')).toHaveText(/Selecciona una plaza/);
    await expect(boton(page)).toBeDisabled();
    await page.locator('.reserva__pagar').click({ force: true });
    await expect(page.locator('[data-pide="plaza"][data-falta]'), 'dice qué falta sin salir del resumen').toBeVisible();
    expect(c.checkout).toHaveLength(0);

    await plaza.getByRole('button').click();
    const sala = page.getByRole('dialog', { name: 'Plazas' });
    await expect(sala.getByRole('button', { name: 'Reformer 1' })).toBeDisabled();
    // «Atrás» cierra el mapa, no la reserva.
    await page.goBack();
    await expect(sala).toHaveCount(0);
    await expect(page.getByTestId('pagar-clase-resumen')).toBeVisible();

    await plaza.getByRole('button').click();
    await sala.getByRole('button', { name: 'Reformer 3', exact: true }).click();
    // Doble toque donde, al cerrarse el mapa, queda el botón que cobra: el segundo toque no paga.
    const usar = (await sala.getByRole('button', { name: 'Usar esta plaza' }).boundingBox())!;
    const cobra = (await boton(page).boundingBox())!;
    const x = cobra.x + cobra.width / 2;
    const y = usar.y + usar.height / 2;
    expect(y > cobra.y && y < cobra.y + cobra.height, 'uno encima del otro: si no, esta prueba no prueba nada').toBe(true);
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(700);
    expect(c.checkout).toHaveLength(0);
    await expect(plaza.getByRole('button')).toHaveText(/Reformer 3/);
    await expect(page.locator('[data-pide="plaza"][data-falta]')).toHaveCount(0);
    await boton(page).click({ timeout: 30_000 });
    await expect.poll(() => c.checkout.length, { timeout: 15_000 }).toBe(1);
    expect(c.checkout[0]).toMatchObject({ planId: 'plan-suelta', sesionId: SESION_ID, spotId: 'sp-3' });
  });

  for (const [caso, sitioPerdido] of [['lo cogieron mientras pagaba', true], ['es suyo', false]] as const) {
    test(`plaza elegida y pagada; ${caso}: ${sitioPerdido ? 'tiene la clase y se le dice que el sitio no' : 'no se dice nada del sitio'}`, async ({ page }) => {
      await montar(page, {
        plazas: true,
        estado: () => ({ body: { estado: 'confirmada', clase: { nombre: 'Reformer', inicio: '2026-08-12T08:00:00Z' }, ...(sitioPerdido ? { sitioPerdido: true } : {}) } }),
      });
      await abrirPago(page);
      await alResumen(page);
      await page.getByTestId('plaza-en-la-reserva').getByRole('button').click();
      const sala = page.getByRole('dialog', { name: 'Plazas' });
      await sala.getByRole('button', { name: 'Reformer 2', exact: true }).click();
      await sala.getByRole('button', { name: 'Usar esta plaza' }).click();
      await boton(page).click({ timeout: 30_000 });
      await adelantar(page, 2);
      await expect(page.getByTestId('reserva-pagada-confirmada')).toBeVisible({ timeout: 20_000 });
      const aviso = page.getByTestId('sitio-perdido');
      if (sitioPerdido) await expect(aviso).toContainText('el sitio que elegiste lo cogieron antes');
      else await expect(aviso).toHaveCount(0);
    });
  }

  test('⚠️ le quitan la plaza al ir a pagar: lo dice, no se cobra y elige otra en el mismo resumen', async ({ page }) => {
    const c = await montar(page, {
      plazas: true,
      checkout: (n) => (n === 1
        ? { status: 409, body: { codigo: 'spot-ocupado', error: 'Ese sitio se acaba de ocupar: elige otro. No te hemos cobrado nada.' } }
        : { body: { clientSecret: `${PI}_secret_x`, importe: 15, descuento: 0, matricula: 0 } }),
    });
    await abrirPago(page);
    await alResumen(page);
    const plaza = page.getByTestId('plaza-en-la-reserva').getByRole('button');
    const sala = page.getByRole('dialog', { name: 'Plazas' });
    await plaza.click();
    await sala.getByRole('button', { name: 'Reformer 2', exact: true }).click();
    await sala.getByRole('button', { name: 'Usar esta plaza' }).click();
    await boton(page).click({ timeout: 30_000 });
    await expect(page.getByTestId('fallo-pago')).toContainText('Ese sitio se acaba de ocupar', { timeout: 15_000 });
    expect(await confirmLlamadas(page)).toBe(0);
    await expect(plaza).toHaveText(/Selecciona una plaza/);
    await expect(boton(page)).toBeDisabled();
    await plaza.click();
    await expect(sala.getByRole('button', { name: 'Reformer 2', exact: true }), 'ya no se le ofrece').toBeDisabled();
    await sala.getByRole('button', { name: 'Reformer 3', exact: true }).click();
    await sala.getByRole('button', { name: 'Usar esta plaza' }).click();
    await boton(page).click({ timeout: 30_000 });
    await expect.poll(() => confirmLlamadas(page), { timeout: 15_000 }).toBe(1);
    expect(c.checkout.map((x) => x.spotId)).toEqual(['sp-2', 'sp-3']);
  });

  test('Stripe no carga su formulario: se dice en la propia pantalla, sin tener que abrir la hoja de la tarjeta', async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { __TENTARE_CARGA_FALLA: 1 }); });
    const c = await montar(page);
    await abrirPago(page);
    await expect(page.getByTestId('tarjeta-no-disponible')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('fila-tarjeta')).toHaveCount(0);
    await expect(continuar(page)).toBeDisabled();
    expect(c.checkout).toHaveLength(0);
  });

  test('Escape con los acuerdos abiertos cierra los acuerdos, no la «Reserva»', async ({ page }) => {
    await montar(page, { condiciones: true });
    await abrirPago(page);
    await page.getByRole('button', { name: /Revisar y aceptar los acuerdos/ }).click({ timeout: 30_000 });
    const acuerdos = page.getByRole('dialog', { name: 'Acuerdos' });
    await expect(acuerdos).toBeVisible();
    await page.keyboard.press('Tab');
    expect(await acuerdos.evaluate((n) => n.contains(document.activeElement)), 'el foco se queda en los acuerdos').toBe(true);
    await page.keyboard.press('Escape');
    await expect(acuerdos).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /^Pagar y reservar / })).toBeVisible();
    await expect(page.locator('.pantalla-completa')).toHaveAttribute('data-abierta', '');
  });
});
