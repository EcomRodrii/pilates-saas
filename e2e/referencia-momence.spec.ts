import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';
import { tokenDeSesion } from './enlace-de-correo';

// Capturas de la app de la clienta al tamaño EXACTO de la referencia (iPhone 16 Pro: 402×874 pt a 3× = 1206×2622),
// para ponerlas al lado de los fotogramas del vídeo. Solo corren con CAPTURAS=<carpeta>; sin ella no hacen nada
// (no son una prueba de producto, son el material de la comparación). Datos inventados, sin cobros.

test.skip(!process.env.CAPTURAS, 'Solo con CAPTURAS=<carpeta>');
test.use({
  serviceWorkers: 'block',
  viewport: { width: 402, height: 874 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
test.describe.configure({ timeout: 180_000 });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { datos_app: true }, created_at: '2026-01-01T00:00:00Z' };
const icono = (n: string, c: string) => `/icono-estudio?inicial=${n}&color=${encodeURIComponent(c)}&size=192`;
const estudio = (slug: string, nombre: string, color: string) => ({ slug, nombre, como: 'alumna', ciudad: 'Madrid', color, icono: icono(nombre[0], color) });
const enDias = (d: number) => { const t = new Date(Date.now() + d * 86_400_000); t.setUTCHours(17, 0, 0, 0); return t.toISOString(); };

const MIS_ESTUDIOS = {
  nombre: 'Lucía',
  estudios: [estudio(SLUG, 'Tentare', '#3d4a36'), estudio('nucleo-reformer', 'Núcleo', '#7a4b3a'), estudio('alba-pilates', 'Alba', '#2f3f55')],
  propias: [],
  proximas: [],
};

/** Las zonas seguras del iPhone 16 Pro (barra de estado 59 pt, indicador de inicio 34 pt), que un navegador no tiene. */
async function comoIphone(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
}

async function montar(page: Page, opciones: Parameters<typeof sembrarSociaCompleta>[1] = {}) {
  await comoIphone(page);
  const andamiaje = await sembrarSociaCompleta(page, {
    recibos: 3, conTarjeta: true, conversaciones: 2, posts: 3, conTienda: true, relojMadrid: true,
    avisos: [
      { id: 'a1', title: 'Plaza confirmada', body: 'Reformer, miércoles a las 10:00.', category: 'reservas', eventType: 'reserva.confirmada' },
      { id: 'a2', title: 'Recibo pendiente', body: 'Mensual ilimitado, 89 €.', category: 'pagos', eventType: 'pago.pendiente', leido: true },
    ],
    ...opciones,
  });
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(USUARIO)));
  await page.addInitScript(([token, usuario]) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario,
    }));
  }, [tokenDeSesion('auth-lucia'), USUARIO] as const);
  await page.route('**/api/app/mis-estudios*', (r) => r.fulfill(json(MIS_ESTUDIOS)));
  await page.route('**/api/app/mis-fichas*', (r) => r.fulfill(json({ fichas: [] })));
  await page.route('**/api/public/regalo/mis-tarjetas*', (r) => r.fulfill(json({ tarjetas: [] })));
  await page.route('**/api/public/regalo/info*', (r) => r.fulfill(json({
    nombreEstudio: 'Tentare', aLaVenta: true, importesEur: [25, 50, 75, 100], permiteImporteLibre: true,
    importeMinEur: 20, importeMaxEur: 500, caducidadMeses: 12, terminos: null,
  })));
  return andamiaje;
}

// [nombre de la captura, ruta]. El nombre es el de la pantalla en la tabla de comparación del PR.
const PANTALLAS: Array<[string, string]> = [
  ['g01-cuenta', '/app/cuenta'],
  ['g02-info-personal', '/app/cuenta/datos'],
  ['g03-bandeja', '/app/bandeja'],
  ['g04-feed', '/app/feed'],
  ['g05-inicio', '/app/inicio'],
  ['g06-buscar', '/app/buscar'],
  ['e01-inicio', `/portal/${SLUG}`],
  ['e02-clases', `/portal/${SLUG}/reservar`],
  ['e03-membresias', `/portal/${SLUG}/comprar`],
  ['e04-a-la-carta', `/portal/${SLUG}/ondemand`],
  ['e05-tarjeta-regalo', `/portal/${SLUG}/regalo`],
  ['e06-comunidad', `/portal/${SLUG}/comunidad`],
  ['e07-detalle-clase', `/portal/${SLUG}/reservar/${SESION_ID}`],
  ['e08-mensajes', `/portal/${SLUG}/mensajes`],
  ['e09-hilo', `/portal/${SLUG}/mensajes/conv-0`],
  ['e10-pagos', `/portal/${SLUG}/pagos`],
  ['e11-perfil', `/portal/${SLUG}/perfil`],
];

for (const [nombre, ruta] of PANTALLAS) {
  test(`referencia · ${nombre}`, async ({ page }) => {
    const andamiaje = await montar(page);
    await page.goto(ruta);
    await expect(page.locator('main, body').first()).toBeVisible({ timeout: 90_000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.clock.runFor(2000);
    await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
    const sin = andamiaje.sinMockear();
    if (sin.length) console.log(nombre, 'sin mockear:', sin.join(', '));
  });
}

test('referencia · e12-hoja-pago (checkout) sin cobro', async ({ page }) => {
  await montar(page);
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  await page.route('**/api/public/checkout-embebido', (r) => r.fulfill(json({ error: 'Pagos en pruebas' }, 500)));
  await page.goto(`/portal/${SLUG}/comprar`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.clock.runFor(1500);
  const boton = page.getByRole('button', { name: /Comprar|Contratar|Pagar/i }).first();
  if (await boton.count()) {
    await boton.click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.CAPTURAS}/e12-hoja-compra.png` });
  }
});

test('referencia · e13-hoja-reserva (la reserva de una clase, sin cobro)', async ({ page }) => {
  await montar(page);
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  await page.goto(`/portal/${SLUG}/reservar`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.clock.runFor(1500);
  await page.getByText('Reservar clase').first().click();
  // La hoja entra con una animación CSS: corre en tiempo real, no con el reloj falso.
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${process.env.CAPTURAS}/e13-hoja-reserva.png` });
});
