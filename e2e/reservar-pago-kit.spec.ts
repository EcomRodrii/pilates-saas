import { test, expect } from '@playwright/test';
import { STRIPE_STUB } from './stripe-stub';

// El pago de /reservar con el kit de la app encendido (capa nueva de serie) y un estudio con tema propio: el formulario
// sale y conserva la marca de Apariencia. Stripe es el falso de `stripe-stub.ts`: aquí no hay red ni cobro.
//
// Corre solo en el job `e2e-capa-defecto`, con `E2E_COLOR_PRIMARIO=#B4552D`. El tema (Carbón + Editorial) lo siembra el
// servidor para el slug `tentare-carbon` (lib/studio-seo.ts).

test.skip(process.env.E2E_CAPA_DEFECTO !== '1' || !process.env.E2E_COLOR_PRIMARIO, 'Solo en su paso del job de CI «capa nueva por defecto»');
test.use({ timezoneId: 'Europe/Madrid', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.setTimeout(180_000);

const SLUG = 'tentare-carbon';
const S = 'studio-test';

const datos = {
  studio: { id: S, nombre: 'Estudio Alma', slug: SLUG, ciudad: 'Marbella', direccion: 'Calle Larios 1', reservaExigirPlan: true, stripeAccountId: 'acct_e2e_dummy', cancelacionVentanaHoras: 12 },
  tiposClase: [{ id: 'tc-r', studioId: S, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }],
  salas: [{ id: 'sala-1', studioId: S, nombre: 'Sala 1', capacidad: 10 }],
  instructores: [{ id: 'ins-1', studioId: S, nombre: 'Ana', rol: 'INSTRUCTOR' }],
  planesTarifa: [{ id: 'plan-suelto', studioId: S, nombre: 'Clase suelta', tipo: 'PUNTUAL', precio: 18, sesiones: 1, activo: true }],
  sesiones: [{ id: 'ses-1', studioId: S, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1', inicio: '2026-08-12T10:00:00+02:00', fin: '2026-08-12T10:50:00+02:00', aforoMaximo: 10, cancelada: false }],
  spots: [], videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [],
  challengeDefinitions: [], citasServicios: [], citasDisponibilidad: [], aforoReservas: [], socia: null,
};

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

test('con el kit activo y tema propio, el formulario de pago se ve y conserva la marca', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
  await page.route('**/rest/v1/**', (r) => r.fulfill(json({ id: S })));
  await page.route('**/auth/v1/**', (r) => r.fulfill(json({})));
  await page.route('**/api/theme**', (r) => r.fulfill(json({})));
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(datos)));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
  await page.route('https://js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  let checkouts = 0;
  await page.route('**/api/public/checkout-embebido', (r) => { checkouts += 1; return r.fulfill(json({ clientSecret: 'pi_3QeXaMPLe000000000000_secret_ExAmPle0000000000000000' })); });

  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click({ timeout: 90_000 });
  await expect(page.getByRole('heading', { name: 'Asegura tu plaza' })).toBeVisible({ timeout: 30_000 });
  await page.getByPlaceholder('Nombre y apellido').fill('Cliente Prueba');
  await page.getByPlaceholder('Email').fill('cliente@example.com');
  await page.getByPlaceholder('Móvil').fill('+34 600 000 000');
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();

  const pagar = page.getByRole('button', { name: 'Pagar 18 € y reservar' });
  await expect(pagar).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByText('stripe-stub').first()).toBeVisible();
  expect(checkouts).toBeGreaterThan(0);

  // El kit está puesto (si no, esta prueba no diría nada de él) y la marca es la del estudio, no el morado de la app.
  const m = await pagar.evaluate((boton) => {
    const raiz = document.querySelector('.reservar-raiz') as HTMLElement;
    const sonda = document.createElement('i');
    sonda.style.color = 'var(--portal-brand)';
    raiz.appendChild(sonda);
    const marca = getComputedStyle(sonda).color;
    sonda.remove();
    return { marca, boton: getComputedStyle(boton).backgroundColor, radio: getComputedStyle(raiz).getPropertyValue('--reservar-radio-tarjeta').trim() };
  });
  expect(m.radio).toBe('16px');
  expect(m.boton).toBe(m.marca);
  const [r, g, b] = m.marca.match(/\d+/g)!.map(Number);
  expect(r, `marca del estudio (terracota), no ${m.marca}`).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(b);

  // Lo único de la marca que llega al iframe de Stripe.
  const stripe = await page.evaluate(() => (window as unknown as { __TENTARE_STRIPE_ELEMENTS?: { appearance?: { variables?: { colorPrimary?: string } } }[] }).__TENTARE_STRIPE_ELEMENTS?.at(-1)?.appearance?.variables?.colorPrimary ?? '');
  const enRgb = await page.evaluate((c) => { const i = document.createElement('i'); i.style.color = c; document.body.appendChild(i); const v = getComputedStyle(i).color; i.remove(); return v; }, stripe);
  expect(enRgb).toBe(m.marca);
});

// Escritorio: los dos botones de compra, con la forma del kit. Solo se miran; no se pulsa ninguno.
test('en escritorio, «Contratar» y «Reservar cita» salen con el radio del kit (captura)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
  await page.route('**/api/**', (r) => r.fulfill(json({})));
  await page.route('**/rest/v1/**', (r) => r.fulfill(json({ id: S })));
  await page.route('**/auth/v1/**', (r) => r.fulfill(json({})));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json({
    ...datos,
    citasServicios: [{ id: 'serv-1', studioId: S, nombre: 'Sesión privada', tipo: 'PRIVADA', duracionMin: 50, precio: 45, autoReservable: true, color: '#7C6A52', descripcion: 'Uno a uno.', activo: true, orden: 0, creadoEn: '2026-01-01T00:00:00Z' }],
    citasDisponibilidad: [{ id: 'disp-1', studioId: S, instructorId: 'ins-1', diaSemana: 3, horaInicio: '09:00', horaFin: '18:00', creadoEn: '2026-01-01T00:00:00Z' }],
    citas: [],
  })));

  await page.goto(`/reservar/${SLUG}?tab=citas`);
  const cita = page.getByRole('button', { name: 'Reservar cita' });
  const contratar = page.getByRole('button', { name: 'Contratar' }).first();
  await expect(cita).toBeVisible({ timeout: 90_000 });
  await expect(contratar).toBeVisible();
  // La captura antes de las comprobaciones de forma: si fallan, queda la imagen para verlo.
  await page.screenshot({ path: 'capturas-kit/reservar-escritorio.png', fullPage: true, animations: 'disabled' });
  await expect(cita).toHaveCSS('border-top-left-radius', '8px');
  await expect(contratar).toHaveCSS('border-top-left-radius', '8px');
});

// El mapa de la sede bajo «sala · dirección». En CI no hay token de Apple: se ve el recuadro con el pin, y «Cómo llegar»
// apunta a la dirección de ESTA sede. El mapa de Apple de verdad solo carga en tentare.app.
for (const caso of [
  { nombre: 'en móvil', ancho: 390, alto: 844, consulta: '', direccion: 'Calle Larios 1', ciudad: 'Marbella' },
  { nombre: 'en escritorio, otra sede', ancho: 1280, alto: 800, consulta: '', direccion: 'Paseo de Almería 7', ciudad: 'Almería' },
  { nombre: 'en el widget incrustado', ancho: 390, alto: 700, consulta: '&embed=1', direccion: 'Calle Larios 1', ciudad: 'Marbella' },
  { nombre: 'sin dirección escrita', ancho: 390, alto: 844, consulta: '', direccion: '', ciudad: 'Marbella' },
]) {
  test(`el mapa de la sede al reservar ${caso.nombre}`, async ({ page }) => {
    await page.setViewportSize({ width: caso.ancho, height: caso.alto });
    await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
    await page.route('**/api/**', (r) => r.fulfill(json({})));
    await page.route('**/rest/v1/**', (r) => r.fulfill(json({ id: S })));
    await page.route('**/auth/v1/**', (r) => r.fulfill(json({})));
    await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
    await page.route('**/api/public/studio-data', (r) => r.fulfill(json({ ...datos, studio: { ...datos.studio, direccion: caso.direccion, ciudad: caso.ciudad } })));

    await page.goto(`/reservar/${SLUG}?tab=clases${caso.consulta}`);
    await page.getByRole('button', { name: /Reformer a las 10:00/ }).click({ timeout: 90_000 });
    await expect(page.getByRole('heading', { name: 'Asegura tu plaza' })).toBeVisible({ timeout: 30_000 });

    const mapa = page.locator('.ficha-mapa-web');
    if (!caso.direccion) {
      await expect(mapa).toHaveCount(0);
      return;
    }
    await expect(mapa.locator('.ficha__pin')).toBeVisible();
    await expect(mapa.locator('.ficha__mapa--vivo')).toHaveCount(0);
    const enlace = mapa.getByRole('link', { name: /Cómo llegar/ });
    await expect(enlace).toBeVisible();
    const destino = decodeURIComponent((await enlace.getAttribute('href'))!.replace(/\+/g, ' '));
    expect(destino).toContain(caso.direccion);
    expect(destino).toContain(caso.ciudad);
    const caja = (await mapa.boundingBox())!;
    expect(caja.x).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width).toBeLessThanOrEqual(caso.ancho);
  });
}

// El listado y «Tus datos» a los anchos de la revisión, con una clase libre y otra completa. Captura para mirarlas;
// además: botón de 44 px, nada se sale a lo ancho y el cambio Lista/Semana se toca.
const conLlena = { ...datos, sesiones: [...datos.sesiones, { ...datos.sesiones[0], id: 'ses-2', inicio: '2026-08-12T12:00:00+02:00', fin: '2026-08-12T12:50:00+02:00', aforoMaximo: 0 }] };
for (const caso of [
  { nombre: '320', ancho: 320, query: '' },
  { nombre: '375', ancho: 375, query: '' },
  { nombre: '390', ancho: 390, query: '' },
  { nombre: 'escritorio', ancho: 1280, query: '' },
  { nombre: 'iframe-390', ancho: 390, query: '&embed=1' },
]) {
  test(`listado y datos: ${caso.nombre} (captura)`, async ({ page }) => {
    await page.setViewportSize({ width: caso.ancho, height: 800 });
    await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
    await page.route('**/api/**', (r) => r.fulfill(json({})));
    await page.route('**/rest/v1/**', (r) => r.fulfill(json({ id: S })));
    await page.route('**/auth/v1/**', (r) => r.fulfill(json({})));
    await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
    await page.route('**/api/public/studio-data', (r) => r.fulfill(json(conLlena)));

    await page.goto(`/reservar/${SLUG}?tab=clases${caso.query}`);
    const boton = page.getByRole('button', { name: /Reformer a las 10:00/ });
    await expect(boton).toBeVisible({ timeout: 90_000 });
    await page.screenshot({ path: `capturas-kit/reservar-listado-${caso.nombre}.png`, fullPage: true, animations: 'disabled' });
    expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await page.getByRole('button', { name: 'Contratar', exact: true }).first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await page.getByRole('button', { name: 'Semana', exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(caso.ancho);

    await boton.click();
    await expect(page.getByRole('heading', { name: 'Asegura tu plaza' })).toBeVisible({ timeout: 30_000 });
    await page.getByPlaceholder('Nombre y apellido').fill('Cliente Prueba');
    // La foto de la clase puede tardar: sin esperarla, la captura enseña un bloque de color que la clienta no ve.
    await page.waitForFunction(() => Array.from(document.images).every((i) => i.loading === 'lazy' || (i.complete && i.naturalWidth > 0)));
    // La pantalla de pago no se toca aquí; el resumen y el botón de «Tus datos» siguen a la vista.
    await expect(page.getByText('Total a pagar')).toBeVisible();
    await expect(page.getByRole('button', { name: /Continuar al pago/ })).toBeVisible();
    // El pie dice la política del estudio, no una promesa fija.
    await expect(page.getByText('Cancelación gratis hasta 12 h antes', { exact: true })).toBeVisible();
    await expect(page.getByText('Cancela cuando quieras')).toHaveCount(0);
    await page.screenshot({ path: `capturas-kit/reservar-datos-${caso.nombre}.png`, fullPage: true, animations: 'disabled' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(caso.ancho);
  });
}
