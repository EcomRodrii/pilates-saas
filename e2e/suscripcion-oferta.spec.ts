import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// La oferta de fin de año (15 % de por vida, lib/billing/oferta-fin-de-ano.ts) en las pantallas de pago. Es dinero:
//  · el precio rebajado y las condiciones ENTERAS se leen antes de pulsar;
//  · si el servidor ya no la aplica (acabó el plazo con la pestaña abierta), no se abre ningún pago: se dice y se vuelve
//    a enseñar el precio normal;
//  · quien ya la tiene ve lo que paga de verdad, también al tocar los complementos.
// Quién la tiene lo decide el servidor: aquí se simula lo que contesta.
// ─────────────────────────────────────────────────────────────────────────────

test.setTimeout(120_000);

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const ACABADA = { error: 'El 15 % de por vida ya no está disponible para tu estudio. No se ha cobrado nada: ahora ves el precio normal.', codigo: 'oferta_acabada' };
const PAGO = { url: 'https://checkout.stripe.com/c/pay/cs_test_e2e' };

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const NUEVO = {
  estudioId: STUDIO_ID, plan: 'ESTUDIO', subscriptionStatus: 'trial_expirado', activo: false, configurado: true,
  esPropietaria: true, bloqueado: true, enPrueba: false, pruebaTermina: null, periodoTermina: null,
  trial: { fase: 'EXPIRADA', diasRestantes: 0, finaliza: null }, ofertaFinDeAno: true,
};

async function montar(page: Page, estado: Record<string, unknown>) {
  await page.addInitScript((uid) => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, AUTH_UID);
  await page.route('**/api/**', (route) => json(route, {}));
  await page.route('**/api/billing/status**', (route) => json(route, estado));
  await page.route('**/rest/v1/**', (route) => json(route, []));
  await page.route('**/rest/v1/studios**', (route) =>
    json(route, { id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen', owner_auth_user_id: AUTH_UID }));
  await page.route('**/rest/v1/rpc/current_studio_id', (route) => json(route, STUDIO_ID));
  await page.route('https://js.stripe.com/**', (route) => route.abort());
}

/** Apunta lo que se le pide al cobro y contesta por orden (la última se repite). */
async function cobro(page: Page, ...respuestas: { status: number; body: unknown }[]) {
  const pedidos: Record<string, unknown>[] = [];
  await page.route('**/api/billing/checkout', async (route) => {
    pedidos.push(route.request().postDataJSON() as Record<string, unknown>);
    const r = respuestas[Math.min(pedidos.length, respuestas.length) - 1];
    await json(route, r.body, r.status);
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Stripe</title>' }));
  return pedidos;
}

test('elegir plan: precio rebajado y condiciones antes de pagar; si ya no toca, se dice y vuelve el precio normal', async ({ page }) => {
  await montar(page, NUEVO);
  const pedidos = await cobro(page, { status: 409, body: ACABADA }, { status: 200, body: PAGO });
  await page.goto('/suscripcion#tu-plan');

  const aviso = page.locator('[data-oferta-fin-de-ano]');
  await expect(aviso).toContainText('Pagas 67,15 € al mes en vez de 79 €', { timeout: 60_000 });
  await expect(aviso).toContainText('hasta el 6 de enero de 2027 incluido');
  await expect(aviso).toContainText('lo conservas para cuando empieces a pagar');
  await expect(aviso).toContainText('ni se suma a otros descuentos');

  await page.getByRole('button', { name: /Continuar con Estudio · 67,15€\/mes/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'ya no está disponible' })).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await expect(page).toHaveURL(/\/suscripcion/);

  await page.getByRole('button', { name: /Continuar con Estudio · 79€\/mes/ }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(pedidos).toEqual([{ plan: 'ESTUDIO', conOferta: true }, { plan: 'ESTUDIO' }]);
});

test('reactivación: lo mismo, sin repetir la petición sola', async ({ page }) => {
  await montar(page, { ...NUEVO, plan: 'BASE', subscriptionStatus: 'gratis_cerrado', trial: { fase: 'SIN_PRUEBA', diasRestantes: 0, finaliza: null },
    gratis: { fase: 'CERRADO', uso: { alumnasActivas: 12, reservas30Dias: 180 }, motivos: ['reservas'], diasRestantes: 0, cierraEl: null, limites: { reservasMes: 150 }, margenDias: 30 } });
  const pedidos = await cobro(page, { status: 200, body: { alojado: true } }, { status: 409, body: ACABADA }, { status: 200, body: { alojado: true } });
  await page.goto(`/studio/${STUDIO_ID}/access_account/reactivate`);

  await expect(page.getByRole('heading', { name: 'Retoma tu estudio por 24,65 €' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/aceptas pagar 24,65\s€\/mes/)).toContainText('hasta el 6 de enero de 2027 incluido');
  await page.getByRole('button', { name: 'Continuar al pago' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'ya no está disponible' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Retoma tu estudio por 29 €' })).toBeVisible();
  expect(pedidos).toEqual([{ plan: 'BASE', incrustado: true, conOferta: true }, { plan: 'BASE', conOferta: true }]);

  await page.getByRole('button', { name: 'Volver a intentarlo' }).click();
  await expect(page.getByText(/aceptas pagar 29\s€\/mes/)).toBeVisible();
  expect(pedidos.slice(2)).toEqual([{ plan: 'BASE', incrustado: true }]);
});

test('quien ya la tiene ve lo que paga de verdad, también al activar un complemento y al pasar a anual', async ({ page }) => {
  const sus = { importe: 2465, intervalo: 'mensual' };
  await montar(page, {
    estudioId: STUDIO_ID, plan: 'BASE', subscriptionStatus: 'active', activo: true, configurado: true, esPropietaria: true,
    bloqueado: false, enPrueba: false, pruebaTermina: null, periodoTermina: '2027-02-15T10:00:00+00:00',
    complementos: { pagaAparte: true, contratados: [], disponibles: ['decisiones', 'sustituciones', 'ia'] },
  });
  await page.route('**/api/billing/mi-suscripcion', (route) => json(route, {
    plan: 'BASE', complementos: [], intervalo: sus.intervalo, importePeriodoCents: sus.importe, rebajaPlanPct: 15, moneda: 'eur',
    proximaRenovacion: '2027-02-15T10:00:00+00:00', accesoHasta: null, estado: 'al_dia', estadoTexto: 'Al día', esCadena: false, metodoPago: null,
    acciones: { actualizarTarjeta: true, cambiarAAnual: true, pasarAEstudio: false, cancelar: true, reactivar: false }, mensajeSinCambios: null, facturas: [],
  }));
  await page.route('**/api/billing/addons', (route) => { sus.importe = 4665; return json(route, { ok: true, addons: ['decisiones'] }); });
  await page.goto('/suscripcion#tu-plan');

  const cabecera = page.getByText('Plan actual', { exact: true }).locator('..');
  await expect(cabecera).toContainText('24,65€', { timeout: 60_000 });
  await expect(page.getByText('Total al mes:')).toContainText('24,65€');

  // El complemento no lleva descuento: 24,65 + 22.
  const fila = page.locator('[data-complemento="decisiones"]');
  await fila.getByRole('button', { name: 'Activar' }).click();
  await expect(page.getByText(/Tu cuota pasará a/)).toContainText('46,65€/mes');
  // Si pasa a anual a la vez, la etiqueta sigue a lo que diga Stripe.
  sus.intervalo = 'anual';
  await page.getByRole('button', { name: /Sí, activar por 22€\/mes/ }).click();
  await expect(cabecera).toContainText('46,65€');
  await expect(cabecera).toContainText('al año, IVA incluido');
});
