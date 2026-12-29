import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page, type Route } from '@playwright/test';
import { widgetPorId, esDisponible } from '../lib/widgets/catalogo.ts';
import { CONFIG_POR_DEFECTO } from '../lib/widgets/config.ts';
import { generarCodigo } from '../lib/widgets/integracion.ts';
import { STRIPE_STUB } from './stripe-stub';

// ─────────────────────────────────────────────────────────────────────────────
// I-060: en el widget sin marco, con la lista de planes larga, el aviso de una
// compra rechazada se ve sin buscarlo. Bundle REAL, todo simulado.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid' });
test.setTimeout(120_000);

const TENTARE = 'http://tentare.example.com';
const ANFITRIONA = 'http://albapilates.example.com';
const S = 'studio-alba';
const SOCIO_ID = 'socio-nativa';
const BUNDLE = path.resolve('public/widget.js');
const cors = { 'access-control-allow-origin': ANFITRIONA, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization' };

test.beforeAll(() => {
  expect(fs.existsSync(BUNDLE), 'Falta public/widget.js: genera el bundle con `npm run build:widget`.').toBe(true);
});

function fx() {
  const ses = (id: string, h: string) => ({
    id, studioId: S, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1',
    inicio: `2026-08-12T${h}:00:00+02:00`, fin: `2026-08-12T${h}:50:00+02:00`, aforoMaximo: 10, cancelada: false,
  });
  const reservas = [
    // A las 10:00 y son las 08:00: dentro de las 12 h, y el estudio no devuelve la sesión.
    { id: 'res-1', studioId: S, socioId: SOCIO_ID, sesionId: 's1', estado: 'CONFIRMADA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: '2026-08-01T09:00:00Z' },
    { id: 'res-2', studioId: S, socioId: SOCIO_ID, sesionId: 's2', estado: 'LISTA_ESPERA', spotId: null, posicionEspera: 1, ofertaExpiraEn: '2026-08-12T08:30:00+02:00', checkInEn: null, creadoEn: '2026-08-02T09:00:00Z' },
  ];
  return {
    studio: {
      id: S, nombre: 'Estudio Alba', slug: 'alba', ciudad: 'Madrid', direccion: 'Calle Mayor 1', email: 'hola@example.com',
      telefono: '+34 600 000 000', stripeAccountId: 'acct_e2e_dummy', cancelacionVentanaHoras: 12, cancelacionDevolverBonoTardia: false, colorPrimario: '#7A2E4F',
    },
    tiposClase: [{ id: 'tc-r', studioId: S, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }],
    salas: [{ id: 'sala-1', studioId: S, nombre: 'Sala 1', capacidad: 10 }],
    instructores: [{ id: 'ins-1', studioId: S, nombre: 'Ana Ruiz', rol: 'INSTRUCTOR' }],
    spots: [], planesTarifa: Array.from({ length: 12 }, (_, i) => ({ id: `plan-${i + 1}`, studioId: S, nombre: `Bono ${i + 1}`, tipo: 'BONO', precio: 50 + i, sesiones: 5, activo: true })), sustitucionesConfirmadas: [], sesiones: [ses('s1', '10'), ses('s2', '18')],
    videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [], challengeDefinitions: [],
    citasServicios: [], citasDisponibilidad: [],
    aforoReservas: reservas.map(r => ({ id: r.id, sesion_id: r.sesionId, estado: r.estado })),
    socia: {
      socio: { id: SOCIO_ID, studioId: S, nombre: 'Cliente', apellidos: 'Prueba', email: 'socia-nativa@example.com', aceptacionContrato: { aceptadoEn: '2026-01-01T00:00:00Z', versionTexto: 'x', ip: null } },
      reservas, plazasFijas: [], recibos: [], suscripciones: [],
    },
  };
}

const responder = (r: Route, cuerpo: unknown, status = 200) =>
  r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: cors })
    : r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(cuerpo) });

async function enSuWeb(page: Page, { anonima = false, condiciones = false } = {}) {
  const w = widgetPorId('horario');
  if (!esDisponible(w)) throw new Error('«Horario y reservas» debería estar disponible');
  const div = /<div data-tentare-booking[^>]*><\/div>/.exec(generarCodigo({ widget: w, config: CONFIG_POR_DEFECTO, origen: TENTARE, slug: 'alba', colorEstudio: '#7A2E4F' }, 'nativa', 'html').codigo)?.[0];
  if (!div) throw new Error('El código sin marco debería llevar su <div>');
  await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  // La red de seguridad PRIMERO: la ruta registrada después gana.
  await page.route(`${TENTARE}/api/public/**`, r => responder(r, { ok: true }));
  await page.route(`${TENTARE}/widget.js`, r => r.fulfill({ path: BUNDLE, contentType: 'text/javascript' }));
  await page.route(`${TENTARE}/widget-checkout.js`, r => r.fulfill({ path: path.resolve('public/widget-checkout.js'), contentType: 'text/javascript', headers: cors }));
  await page.route('https://js.stripe.com/**', r => r.fulfill({ contentType: 'application/javascript', body: STRIPE_STUB }));
  await page.route(`${TENTARE}/widget-fuentes/**`, r => r.fulfill({ status: 404 }));
  await page.route(`${TENTARE}/api/public/studio-data**`, r => {
    const f = anonima ? { ...fx(), socia: null } : fx();
    return responder(r, condiciones ? { ...f, studio: { ...f.studio, politicaPrivacidad: 'Privacidad de prueba.', terminosServicio: 'Condiciones de prueba.' } } : f);
  });
  await page.route(`${TENTARE}/api/public/session**`, r => anonima
    ? responder(r, { error: 'sin ficha' }, 404)
    : responder(r, { socioId: SOCIO_ID, nombre: 'Cliente Prueba', email: 'socia-nativa@example.com' }));
  if (!anonima) await page.addInitScript(() => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: 'auth-e2e', email: 'socia-nativa@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  });
  await page.route(`${ANFITRIONA}/**`, r => r.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alba</title></head><body style="margin:0;padding:24px;font-family:Georgia,serif"><h1>Horarios</h1>${div}<script src="${TENTARE}/widget.js" async></script></body></html>`,
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ANFITRIONA}/horarios`);
  if (anonima) return;
  await page.getByRole('button', { name: 'Planes', exact: false }).first().click({ timeout: 60_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Planes y bonos' })).toBeVisible({ timeout: 30_000 });
}

// Lo que hace auth-js cuando en otra pestaña entra una cuenta: guarda la sesión y avisa por su canal.
const entra = (page: Page, id: string, email: string) => page.evaluate(([id, email]) => {
  const sesion = {
    access_token: `e2e-fake-token-${id}`, refresh_token: `e2e-fake-refresh-${id}`, expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
    user: { id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  };
  localStorage.setItem('sb-portal-auth', JSON.stringify(sesion));
  new BroadcastChannel('sb-portal-auth').postMessage({ event: 'SIGNED_IN', session: sesion });
}, [id, email]);

test('lista larga: el aviso de una compra rechazada queda a la vista, junto al plan pulsado', async ({ page }) => {
  await enSuWeb(page);
  let intentos = 0;
  await page.route(`${TENTARE}/api/public/checkout-embebido**`, r => {
    if (r.request().method() !== 'OPTIONS') intentos++;
    return responder(r, { error: 'Ya tienes este bono.', codigo: 'ya-pagado' }, 409);
  });
  const ultimo = page.getByRole('button', { name: 'Comprar' }).last();
  await ultimo.scrollIntoViewIfNeeded();
  await ultimo.click();
  const aviso = page.getByRole('alert');
  await expect(aviso).toBeInViewport({ timeout: 15_000 });
  const [cajaAviso, cajaBoton] = [await aviso.boundingBox(), await ultimo.boundingBox()];
  expect(Math.abs(cajaAviso!.y - cajaBoton!.y), 'junto al plan, no arriba de la lista').toBeLessThan(200);
  // Sin clave publicable en el bundle el aviso sale sin llegar a pedir el cobro: las dos formas valen.
  expect(intentos).toBeLessThanOrEqual(1);
});

test('con las condiciones del estudio: sin aceptarlas no se pide el cobro y se le dice junto al plan; aceptadas, viaja que lo ha hecho', async ({ page }) => {
  await enSuWeb(page, { condiciones: true });
  const cobros: Record<string, unknown>[] = [];
  await page.route(`${TENTARE}/api/public/checkout-embebido**`, r => {
    if (r.request().method() !== 'OPTIONS') cobros.push(r.request().postDataJSON() as Record<string, unknown>);
    return responder(r, { error: 'Ya tienes este bono.', codigo: 'ya-pagado' }, 409);
  });
  const casilla = page.getByRole('checkbox');
  await expect(casilla).not.toBeChecked();
  await page.getByRole('button', { name: 'condiciones del servicio' }).click();
  await expect(page.getByText('Condiciones de prueba.')).toBeVisible();
  const comprar = page.getByRole('button', { name: 'Comprar' }).last();
  await comprar.click();
  const aviso = page.getByRole('alert');
  await expect(aviso).toBeInViewport({ timeout: 15_000 });
  await expect(aviso).toContainText('acept');
  expect(cobros).toHaveLength(0);
  await casilla.check();
  await comprar.click();
  await expect.poll(() => cobros.length, { timeout: 15_000 }).toBe(1);
  expect(cobros[0]).toMatchObject({ aceptaCondiciones: true });
});

test('⚠️ de la tarjeta al Bizum en el widget: manda el cobro que tenía en pantalla y, si no se puede seguir, dice por qué', async ({ page }) => {
  await enSuWeb(page);
  await page.route(`${TENTARE}/api/public/checkout-embebido**`, r => responder(r, { clientSecret: 'pi_w_secret_x', importe: 61, total: 61 }));
  const pedidos: Record<string, unknown>[] = [];
  await page.route(`${TENTARE}/api/stripe/checkout**`, r => {
    if (r.request().method() !== 'OPTIONS') pedidos.push(r.request().postDataJSON() as Record<string, unknown>);
    return responder(r, { codigo: 'pago-en-curso', pi: 'pi_w', error: 'Ya has pagado este plan. No vuelvas a pagar.' }, 409);
  });
  await page.getByRole('button', { name: 'Comprar' }).last().click();
  await page.getByRole('button', { name: 'Pagar con Bizum' }).click({ timeout: 30_000 });
  await expect(page.getByRole('alert')).toContainText('No vuelvas a pagar', { timeout: 15_000 });
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ pagoAnterior: 'pi_w_secret_x', abandonaPagoAnterior: true, bizum: true });
});

test('si en el mismo navegador entra otra persona, la hoja de planes de la anterior se cierra', async ({ page }) => {
  await enSuWeb(page);
  await page.route(`${TENTARE}/api/public/session**`, r => responder(r, { socioId: 'socio-otra', nombre: 'Otra Persona', email: 'otra@example.com' }));
  await entra(page, 'auth-e2e-b', 'otra@example.com');
  await expect(page.getByRole('heading', { level: 2, name: 'Planes y bonos' })).toHaveCount(0);
});

test('el formulario de alta se vacía si en el mismo navegador entra otra persona', async ({ page }) => {
  await enSuWeb(page, { anonima: true });
  await page.getByRole('button', { name: 'Iniciar sesión' }).click({ timeout: 60_000 });
  await entra(page, 'auth-e2e-a', 'primera@example.com');
  await page.getByPlaceholder('Tu nombre').fill('Primera Persona');
  await page.getByPlaceholder('Tu teléfono').fill('600111222');
  await entra(page, 'auth-e2e-b', 'otra@example.com');
  await expect(page.getByPlaceholder('Tu nombre')).toHaveValue('');
  await expect(page.getByPlaceholder('Tu teléfono')).toHaveValue('');
});
