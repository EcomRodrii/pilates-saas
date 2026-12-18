import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG } from './socia-completa';
import { montarReferencia, json } from './referencia-datos';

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

/** Las zonas seguras del iPhone 16 Pro (barra de estado 59 pt, indicador de inicio 34 pt), que un navegador no tiene. */
async function comoIphone(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
}

async function montar(page: Page, opciones: Parameters<typeof montarReferencia>[1] = {}) {
  await comoIphone(page);
  return montarReferencia(page, opciones);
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
  ['g08-amigas', `/portal/${SLUG}/amigas`],
  ['g09-mis-bonos', `/portal/${SLUG}/bonos`],
  ['g10-metodos-pago', `/portal/${SLUG}/perfil/pago`],
  ['g11-asistencia', '/app/cuenta/asistencia'],
  ['g21-configuracion', '/app/cuenta/configuracion'],
  ['g20-borrar-cuenta', '/app/cuenta/borrar'],
  ['e15-mis-reservas', `/portal/${SLUG}/mis-reservas`],
  ['e16-ayuda', `/portal/${SLUG}/ayuda`],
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

/** Un estado que se alcanza tocando algo: abre la ruta, pulsa, espera la animación REAL y captura. */
async function conToque(page: Page, nombre: string, ruta: string, tocar: (p: Page) => Promise<void>) {
  await montar(page);
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  await page.goto(ruta);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.clock.runFor(1500);
  await tocar(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
}

test('referencia · g07-hoja-estudios (selector de estudio)', async ({ page }) => {
  await conToque(page, 'g07-hoja-estudios', '/app/inicio', (p) => p.getByRole('button', { name: 'Ver todo' }).click());
});
test('referencia · e17-hoja-filtros (Clases)', async ({ page }) => {
  await conToque(page, 'e17-hoja-filtros', `/portal/${SLUG}/reservar`, (p) => p.getByTestId('abrir-filtros').click());
});
test('referencia · g12-busqueda-estudio', async ({ page }) => {
  await conToque(page, 'g12-busqueda-estudio', `/portal/${SLUG}`, async (p) => {
    await p.getByRole('button', { name: /Buscar en/ }).click();
    await p.getByRole('dialog').getByRole('searchbox').fill('Ref');
    await expect(p.locator('.buscador-pantalla__lista li').first()).toBeVisible({ timeout: 30_000 });
  });
});
test('referencia · g13-feed-detalle', async ({ page }) => {
  await conToque(page, 'g13-feed-detalle', `/portal/${SLUG}/comunidad`, async (p) => { await p.locator('article').first().click().catch(() => {}); });
});
test('referencia · e18-regalo-importes', async ({ page }) => {
  await conToque(page, 'e18-regalo-importes', `/portal/${SLUG}/regalo`, async () => {});
});
test('referencia · g14-ficha-bono', async ({ page }) => {
  await conToque(page, 'g14-ficha-bono', `/portal/${SLUG}/comprar`, (p) => p.locator('.tarjeta-bono__ficha').first().click());
});
test('referencia · g15-hoja-info', async ({ page }) => {
  await conToque(page, 'g15-hoja-info', `/portal/${SLUG}`, (p) => p.getByRole('button', { name: /^Más opciones/ }).click());
});
test('referencia · g16-hoja-qr', async ({ page }) => {
  await conToque(page, 'g16-hoja-qr', `/portal/${SLUG}`, async (p) => {
    await p.route('**/api/public/qr-acceso', (r) => r.fulfill(json({ activo: true, qr: 'QR-FICTICIO-DE-PRUEBA' })));
    await p.locator('.cabecera-estudio__qr').click();
  });
});
test('referencia · g17-productos', async ({ page }) => {
  await conToque(page, 'g17-productos', `/portal/${SLUG}/comprar?ver=producto`, async () => {});
});
test('referencia · g18-mensajes-hilo', async ({ page }) => {
  await conToque(page, 'g18-mensajes-hilo', `/portal/${SLUG}/mensajes`, (p) => p.getByText('Hola, ¿en qué podemos ayudarte?').first().click().catch(() => {}));
});
test('referencia · g19-clases-otro-dia', async ({ page }) => {
  await conToque(page, 'g19-clases-otro-dia', `/portal/${SLUG}/reservar`, (p) => p.getByRole('tab', { name: /13/ }).click());
});
