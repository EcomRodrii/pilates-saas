import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Sin nombre fiscal y NIF no se abre un pago nuevo: la propietaria los completa en
// un diálogo sin salir del pago. Quién los tiene lo decide el servidor (probado en
// lib/billing/checkout-datos-factura-ruta.test.ts, también TEST, renovación y plan
// gratis): aquí se simula lo que contesta y se mira la pantalla. Datos ficticios.
// ─────────────────────────────────────────────────────────────────────────────

test.setTimeout(180_000);

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const RUTA = `/studio/${STUDIO_ID}/access_account/reactivate`;
const FALTAN = { status: 409, body: { error: 'Para tu factura necesitamos tu nombre fiscal y un NIF válido.', codigo: 'datos_fiscales', datos: { razonSocial: '', nif: '' } } };
const SIN_STRIPE = { status: 503, body: { error: 'No hemos podido preparar los datos de tu factura y no se ha abierto ningún pago.' } };
const PAGO = { status: 200, body: { url: 'https://checkout.stripe.com/c/pay/cs_test_e2e' } };

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const BLOQUEADA = {
  estudioId: STUDIO_ID, plan: 'BASE', subscriptionStatus: 'gratis_cerrado', activo: false, configurado: true,
  esPropietaria: true, bloqueado: true, enPrueba: false, pruebaTermina: null, periodoTermina: null,
  trial: { fase: 'SIN_PRUEBA', diasRestantes: 0, finaliza: null },
  gratis: { fase: 'CERRADO', uso: { alumnasActivas: 12, reservas30Dias: 180 }, motivos: ['reservas'], diasRestantes: 0, cierraEl: null, limites: { reservasMes: 150 }, margenDias: 30 },
  complementos: { pagaAparte: false, contratados: [], disponibles: ['decisiones', 'sustituciones', 'ia'] },
};
const PRUEBA_ACABADA = {
  estudioId: STUDIO_ID, plan: 'ESTUDIO', subscriptionStatus: 'trial_expirado', activo: false, configurado: true,
  esPropietaria: true, bloqueado: true, enPrueba: false, pruebaTermina: null, periodoTermina: null,
  trial: { fase: 'EXPIRADA', diasRestantes: 0, finaliza: null },
};

async function montar(page: Page, estado: Record<string, unknown>, ...respuestas: { status: number; body: unknown }[]) {
  await page.addInitScript((uid) => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, AUTH_UID);
  await page.route('**/api/**', (route) => json(route, {}));
  await page.route('**/api/billing/status**', (route) => json(route, estado));
  await page.route('**/rest/v1/**', (route) => json(route, []));
  await page.route('**/rest/v1/studios**', (route) =>
    json(route, { id: STUDIO_ID, nombre: 'Studio Prueba', slug: 'studio-prueba', owner_auth_user_id: AUTH_UID }));
  await page.route('**/rest/v1/rpc/current_studio_id', (route) => json(route, STUDIO_ID));
  await page.route('https://js.stripe.com/**', (route) => route.abort());
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Stripe</title>' }));
  const pedidos: Record<string, unknown>[] = [];
  await page.route('**/api/billing/checkout', async (route) => {
    pedidos.push(route.request().postDataJSON() as Record<string, unknown>);
    const r = respuestas[Math.min(pedidos.length, respuestas.length) - 1];
    await json(route, r.body, r.status);
  });
  return pedidos;
}

const dialogo = (page: Page) => page.getByRole('dialog', { name: 'Datos para tu factura' });

async function rellenar(page: Page, razon: string, nif: string, fuera = false) {
  const d = dialogo(page);
  await d.getByLabel('Nombre fiscal o razón social').fill(razon);
  await d.getByLabel('NIF / CIF o identificación fiscal').fill(nif);
  if (fuera) await d.getByLabel('Mi negocio está fuera de España').check();
  await d.getByRole('button', { name: 'Guardar y continuar al pago' }).click();
}

for (const [caso, nif, fuera] of [['NIE', 'X1234567L', false], ['fuera de España', 'CHE-123.456.789', true]] as const) {
  test(`reactivación, ${caso}: faltan datos, se completan y se manda lo tecleado`, async ({ page }) => {
    const pedidos = await montar(page, BLOQUEADA, FALTAN, PAGO);
    await page.goto(RUTA);
    await expect(dialogo(page)).toBeVisible({ timeout: 120_000 });
    await rellenar(page, 'Ana Ejemplo', nif, fuera);
    await expect.poll(() => pedidos.length).toBe(2);
    expect(pedidos[1]).toEqual({ plan: 'BASE', incrustado: true, datosFiscales: { razonSocial: 'Ana Ejemplo', nif, noResidente: fuera } });
  });
}

test('reactivación: cerrar el diálogo no deja sin salida, y si Stripe no acepta los datos se dice', async ({ page }) => {
  const pedidos = await montar(page, BLOQUEADA, FALTAN, FALTAN, SIN_STRIPE);
  await page.goto(RUTA);
  await dialogo(page).getByRole('button', { name: /Cerrar|Close/ }).click({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Volver a intentarlo' }).click();
  await rellenar(page, 'Ana Ejemplo', '12345678Z');
  await expect(page.getByRole('alert').filter({ hasText: 'no se ha abierto ningún pago' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${RUTA}$`));
  expect(pedidos).toHaveLength(3);
});

test('con descuento (pago en la página de Stripe) también se piden los datos', async ({ page }) => {
  const pedidos = await montar(page, BLOQUEADA, { status: 200, body: { alojado: true } }, FALTAN, PAGO);
  await page.goto(RUTA);
  await page.getByRole('button', { name: 'Continuar al pago' }).click({ timeout: 120_000 });
  await rellenar(page, 'Ana Ejemplo', '12345678Z');
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(pedidos[2]).toEqual({ plan: 'BASE', datosFiscales: { razonSocial: 'Ana Ejemplo', nif: '12345678Z', noResidente: false } });
});

for (const [donde, ancho, alto] of [['móvil', 390, 844], ['ordenador', 1440, 900]] as const) {
  test(`planes en ${donde}: el diálogo se ve entero, se puede escribir y lleva al pago`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    const pedidos = await montar(page, PRUEBA_ACABADA, FALTAN, PAGO);
    await page.goto('/suscripcion#tu-plan');
    await page.getByRole('button', { name: /Continuar con Estudio/ }).click({ timeout: 120_000 });
    await expect(dialogo(page)).toBeInViewport({ ratio: 1 });
    await rellenar(page, 'Ana Ejemplo', '12345678Z');
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    expect(pedidos[1]).toMatchObject({ plan: 'ESTUDIO', datosFiscales: { nif: '12345678Z' } });
  });
}

test('con los datos ya puestos no aparece ningún diálogo', async ({ page }) => {
  await montar(page, PRUEBA_ACABADA, PAGO);
  await page.goto('/suscripcion#tu-plan');
  await page.getByRole('button', { name: /Continuar con Estudio/ }).click({ timeout: 120_000 });
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
});

const GRATIS = {
  estudioId: STUDIO_ID, plan: 'BASE', subscriptionStatus: 'gratis', activo: true, configurado: true, esPropietaria: true,
  bloqueado: false, enPrueba: false, pruebaTermina: null, periodoTermina: null, trial: { fase: 'SIN_PRUEBA', diasRestantes: 0, finaliza: null },
  gratis: { fase: 'DENTRO', uso: { alumnasActivas: 42, reservas30Dias: 96 }, motivos: [], diasRestantes: 0, cierraEl: null, limites: { reservasMes: 150 }, margenDias: 30 },
};

for (const [donde, ancho, alto] of [['móvil', 390, 844], ['ordenador', 1440, 900]] as const) {
  test(`hoja «Cambia de plan» en ${donde}: el diálogo queda encima, se escribe y lleva al pago`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    const pedidos = await montar(page, GRATIS, FALTAN, PAGO);
    await page.goto('/suscripcion#tu-plan');
    await page.getByRole('button', { name: 'Cambiar plan' }).click({ timeout: 120_000 });
    await page.getByRole('dialog', { name: 'Cambia de plan' }).getByRole('button', { name: 'Pasarme a Estudio' }).click();
    await expect(dialogo(page)).toBeInViewport({ ratio: 1 });
    await rellenar(page, 'Ana Ejemplo', '12345678Z');
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    expect(pedidos[1]).toMatchObject({ plan: 'ESTUDIO', datosFiscales: { nif: '12345678Z' } });
  });
}
