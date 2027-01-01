import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { encenderDisenoNuevo } from './diseno-nuevo';
import { abrirClaseSinSesion } from './reservar-sin-cuenta';

// Quien ya va al estudio pero no tiene su correo en la ficha: pide entrar en ella y NO se le crea otra. A tamaño de
// móvil. La API es simulada; las reglas del servidor se prueban en supabase/tests/acceso-ficha.test.ts.

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const CUOTA = { id: 'plan-mes', studioId: STUDIO_ID, nombre: 'Cuota ilimitada', tipo: 'MENSUAL', precio: 60, activo: true };
const TOKEN = 'a'.repeat(43);
// Pedir la ficha lleva la aceptación de las condiciones del estudio, firmada con el nombre escrito.
const ACEPTADA = { fecha: expect.any(String), firma: 'Ana Test', versionTexto: expect.any(String) };

test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function montar(page: Page, ruta: string) {
  await sembrarSociaLista(page);
  await encenderDisenoNuevo(page);
  const c = { altas: 0, pagos: 0, lecturas: 0, acceso: [] as Record<string, unknown>[] };
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  f.planesTarifa = [CUOTA];
  // Los page.route propios, SIEMPRE después del andamiaje (gana el último registrado).
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json({ ...f, socia: null })));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin ficha' }, 404)));
  await page.route((u) => u.pathname === '/api/public/socio', (r) => {
    c.altas += 1;
    return r.fulfill(json({ error: '¿Ya eres cliente?', codigo: 'ELIGE_SI_ERES_CLIENTE' }, 409));
  });
  await page.route((u) => u.pathname === '/api/public/checkout-embebido', (r) => { c.pagos += 1; return r.fulfill(json({}, 500)); });
  await page.route((u) => u.pathname === '/api/public/acceso-ficha', (r) => {
    if (r.request().method() !== 'POST') c.lecturas += 1;
    if (r.request().method() !== 'POST') return r.fulfill(json({ activo: true, conFicha: false, solicitud: null, preguntar: true }));
    c.acceso.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(json({ ok: true, resultado: 'pendiente' }));
  });
  await page.goto(ruta, { waitUntil: 'domcontentloaded' });
  return c;
}

test('al comprar sin ficha se le pregunta si ya es cliente: pide la suya, sin crear otra ni pagar', async ({ page }) => {
  const c = await montar(page, `/portal/${SLUG}/comprar`);
  await page.locator('main').getByRole('button', { name: /^(Contratar|Comprar)/ }).first().click({ timeout: 60_000 });
  const condiciones = page.getByTestId('alta-al-reservar');
  await condiciones.getByLabel('Tu nombre').fill('Ana Test');
  await condiciones.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();

  const pregunta = page.getByTestId('pregunta-cliente');
  await expect(pregunta).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/acceso/cliente$`));
  await pregunta.getByLabel('Nombre y apellidos').fill('Ana Test');
  await pregunta.getByLabel('Móvil').fill('600111222');
  // Sin aceptar las condiciones no se pide nada.
  await pregunta.getByRole('button', { name: 'Sí, ya soy cliente' }).click();
  await expect(pregunta.getByRole('alert')).toContainText('Acepta las condiciones');
  expect(c.acceso).toEqual([]);
  await pregunta.getByRole('checkbox').check();
  await pregunta.getByRole('button', { name: 'Sí, ya soy cliente' }).click();

  await expect(page.getByTestId('solicitud-acceso-enviada')).toBeVisible();
  expect(c.acceso).toEqual([{ studioId: STUDIO_ID, accion: 'solicitar', nombre: 'Ana Test', telefono: '600111222', aceptacion: ACEPTADA }]);
  expect([c.altas, c.pagos]).toEqual([1, 0]);
  // Escribir no vuelve a consultar el estado (dos como mucho: en desarrollo React monta dos veces).
  expect(c.lecturas).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('si las condiciones han cambiado, se leen y se aceptan otra vez', async ({ page }) => {
  const c = await montar(page, `/portal/${SLUG}/acceso/cliente`);
  let intentos = 0;
  await page.route((u) => u.pathname === '/api/public/acceso-ficha', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    intentos += 1;
    return intentos > 1 ? r.fallback() : r.fulfill(json({
      error: 'Las condiciones del estudio han cambiado. Léelas y acéptalas de nuevo.', codigo: 'CONDICIONES_CAMBIADAS',
    }, 409));
  });
  const pregunta = page.getByTestId('pregunta-cliente');
  await expect(pregunta).toBeVisible({ timeout: 60_000 });
  await pregunta.getByLabel('Nombre y apellidos').fill('Ana Test');
  await pregunta.getByRole('checkbox').check();
  await pregunta.getByRole('button', { name: 'Sí, ya soy cliente' }).click();

  await expect(pregunta.getByRole('alert')).toContainText('han cambiado');
  await expect(pregunta.getByRole('checkbox')).not.toBeChecked();
  await pregunta.getByRole('checkbox').check();
  await pregunta.getByRole('button', { name: 'Sí, ya soy cliente' }).click();
  await expect(page.getByTestId('solicitud-acceso-enviada')).toBeVisible();
  expect([intentos, c.acceso.length]).toEqual([2, 1]);
});

test('con enlace personal: el nombre se puede escribir entero y el código no se queda en la dirección', async ({ page }) => {
  const c = await montar(page, `/portal/${SLUG}/acceso/cliente#invita=${TOKEN}`);
  const vista = page.getByTestId('acceso-con-enlace');
  await expect(vista).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toContain(TOKEN);
  await vista.getByLabel('Tu nombre').pressSequentially('Ana Test');
  await vista.getByRole('checkbox').check();
  await vista.getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByTestId('solicitud-acceso-enviada')).toBeVisible();
  expect(c.acceso).toEqual([{ studioId: STUDIO_ID, accion: 'canjear', token: TOKEN, nombre: 'Ana Test', telefono: '', aceptacion: ACEPTADA }]);
  expect(c.altas).toBe(0);
});

test.describe('pagar sin cuenta', () => {
  test.use({ timezoneId: 'Europe/Madrid' });

  test('en «Tus datos», quien dice que ya es cliente pasa a entrar sin que se cree ningún cobro', async ({ page }) => {
    let cobros = 0;
    await page.route((u) => u.pathname === '/api/public/checkout-embebido' || u.pathname === '/api/stripe/checkout',
      (r) => { cobros += 1; return r.fulfill(json({}, 500)); });
    await abrirClaseSinSesion(page);
    await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
    // Quien llega por primera vez sigue pudiendo pagar sin cuenta.
    await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeVisible();
    await page.getByRole('button', { name: '¿Ya eres cliente? Entra antes de pagar' }).click();
    await expect(page.getByText('Entra para reservar').first()).toBeVisible({ timeout: 30_000 });
    expect(cobros).toBe(0);
  });
});
