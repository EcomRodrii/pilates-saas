import { test, expect } from '@playwright/test';
import { SLUG, SESION_ID, conSesiones, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { encenderDisenoNuevo } from './diseno-nuevo';

// Captura del fundador (18-dic): en Clases, la reservada ofrece «Cancelar reserva» (con «Ver reserva» arriba), la tira
// de días no pisa las secciones y la última tarjeta se ve entera por encima del pie fijo.
const base = `/portal/${SLUG}`;
const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
test.describe.configure({ timeout: 120_000 });

test('clase reservada: cancelar con su confirmación, ver la reserva y llegar al final', async ({ page }, info) => {
  await encenderDisenoNuevo(page);
  await sembrarSociaLista(page, { relojMadrid: true });
  const horas = ['10:00', '12:00', '17:00', '19:00', '21:00'];
  const f = conSesiones(fixtureSociaLista() as unknown as Record<string, unknown>,
    horas.map((hora, i) => ({ id: i === 4 ? SESION_ID : `otra-${i}`, hora }))) as Record<string, unknown>;
  const socia = f.socia as { socio: { id: string; studioId: string }; reservas: unknown[] };
  socia.reservas = [{ id: 'res-1', studioId: socia.socio.studioId, socioId: socia.socio.id, sesionId: SESION_ID, estado: 'CONFIRMADA', creadoEn: '2026-08-01T00:00:00Z' }];
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));

  await page.goto(`${base}/reservar`, { waitUntil: 'domcontentloaded' });
  const suya = page.locator(`[data-testid="fila-horario"][data-clase="${SESION_ID}"]`);
  await expect(suya).toBeVisible({ timeout: 45_000 });
  await expect(suya.getByRole('link', { name: /Ver reserva/ })).toHaveAttribute('href', `${base}/mis-reservas/res-1`);

  // La que se puede reservar dice las plazas en el botón y no las repite arriba.
  const libre = page.locator('[data-testid="fila-horario"][data-clase="otra-0"]');
  await expect(libre).toContainText('10 plazas');
  await expect(libre.locator('.badge')).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)');

  // Aire entre las secciones del estudio y la tira de días.
  expect(await page.locator('.reservar-fijo').evaluate((e) => parseFloat(getComputedStyle(e).paddingTop))).toBeGreaterThanOrEqual(8);

  // Abajo del todo, el botón de la última queda por encima del pie fijo.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const boton = suya.getByRole('button', { name: /Cancelar reserva/ });
  await expect.poll(async () => {
    const [b, pie] = await Promise.all([boton.boundingBox(), page.locator('.pie-horario').boundingBox()]);
    return b && pie ? pie.y - (b.y + b.height) : -1;
  }).toBeGreaterThan(0);
  // El pie, pegado al borde de abajo.
  await expect.poll(async () => { const p = await page.locator('.pie-horario').boundingBox(); return p ? Math.round(p.y + p.height) : 0; }).toBe(844);
  if (process.env.CAPTURA) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: process.env.CAPTURA });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(800);
    await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-arriba.png') });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  }
  await info.attach('clases', { body: await page.screenshot(), contentType: 'image/png' });

  await boton.click();
  await expect(page).toHaveURL(`${base}/mis-reservas`, { timeout: 30_000 });
  await expect(page.getByRole('dialog')).toContainText('¿Cancelar esta clase?', { timeout: 30_000 });
});

// Segundo hallazgo del cliente de iOS: tras reservar, el horario quedaba desplazado con la tarjeta «Reservada» y NADA para
// salir —la cabecera con las secciones se había ido y en este diseño no hay barra abajo—. Ahora, desplazado, hay un enlace fijo.
test('desplazado, el horario ofrece «Volver al estudio» a la vista, también entrando por enlace directo, sin tocar la reserva', async ({ page }) => {
  await encenderDisenoNuevo(page);
  await sembrarSociaLista(page, { relojMadrid: true });
  const horas = ['10:00', '12:00', '17:00', '19:00', '21:00'];
  const f = conSesiones(fixtureSociaLista() as unknown as Record<string, unknown>,
    horas.map((hora, i) => ({ id: i === 4 ? SESION_ID : `otra-${i}`, hora }))) as Record<string, unknown>;
  const socia = f.socia as { socio: { id: string; studioId: string }; reservas: unknown[] };
  socia.reservas = [{ id: 'res-1', studioId: socia.socio.studioId, socioId: socia.socio.id, sesionId: SESION_ID, estado: 'CONFIRMADA', creadoEn: '2026-08-01T00:00:00Z' }];
  let cancelaciones = 0;
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route('**/api/public/reserva', (r) => { if (r.request().method() !== 'GET') cancelaciones++; return r.fallback(); });

  // Enlace directo: sin historial detrás.
  await page.goto(`${base}/reservar`, { waitUntil: 'domcontentloaded' });
  const suya = page.locator(`[data-testid="fila-horario"][data-clase="${SESION_ID}"]`);
  await expect(suya).toBeVisible({ timeout: 45_000 });
  const salida = page.getByTestId('horario-volver-estudio');
  await expect(salida, 'arriba del todo la cabecera ya trae las secciones').toBeHidden();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(salida).toBeVisible();
  const caja = await salida.boundingBox();
  expect(caja && caja.height >= 44 && caja.y >= 0 && caja.y < 120, 'a la vista, arriba, con tamaño de dedo').toBeTruthy();
  await expect(suya.getByRole('button', { name: /Cancelar reserva/ })).toBeVisible();

  // En un iPhone real el nombre del estudio, centrado, PISABA al enlace (captura del 21-dic). Con un nombre largo, el peor caso,
  // el enlace y el nombre no pueden solaparse: el nombre se recorta con «…» en lo que deja el enlace.
  await page.locator('.reservar-fijo__nombre').evaluate((el) => { el.textContent = 'Estudio de prueba (ficticio) con un nombre muy largo'; });
  const [enlace, nombre] = await Promise.all([salida.boundingBox(), page.locator('.reservar-fijo__nombre').boundingBox()]);
  expect(enlace && nombre && enlace.x + enlace.width <= nombre.x + 0.5, 'el enlace y el nombre del estudio no se solapan').toBeTruthy();

  await salida.click();
  await expect(page).toHaveURL(new RegExp(`${base}/?$`), { timeout: 30_000 });
  expect(cancelaciones, 'salir no cancela ni toca la reserva').toBe(0);
});
