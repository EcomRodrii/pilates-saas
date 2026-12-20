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
  await page.route('**/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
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
  await page.route('**/api/public/session', (r) => r.fulfill(json({ error: 'sin sesión' }, 401)));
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
