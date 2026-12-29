import { test, expect } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';

// El diseño nuevo dentro del estudio, pantalla a pantalla. Con CAPTURAS=<carpeta> las guarda. Datos inventados.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

const PANTALLAS: Array<[string, string]> = [
  ['ficha-clase', `/reservar/${SESION_ID}`],
  ['pagos', '/pagos'],
  ['recibo', '/pagos/rec-2'],
  ['tienda', '/comprar'],
  ['mensajes', '/mensajes'],
  ['hilo', '/mensajes/conv-0'],
  ['avisos', '/notificaciones'],
  ['perfil', '/perfil'],
  ['perfil-datos', '/perfil/datos'],
  ['perfil-pago', '/perfil/pago'],
  ['perfil-preferencias', '/perfil/preferencias'],
  ['perfil-privacidad', '/perfil/privacidad'],
  ['perfil-seguridad', '/perfil/seguridad'],
  ['perfil-qr', '/perfil/qr'],
];

for (const [nombre, ruta] of PANTALLAS) {
  test(`diseño nuevo · ${nombre}`, async ({ page }) => {
    const andamiaje = await sembrarSociaCompleta(page, {
      recibos: 3, conTarjeta: true, conversaciones: 2, relojMadrid: true,
      avisos: [
        { id: 'a1', title: 'Plaza confirmada', body: 'Reformer, miércoles a las 10:00.', category: 'reservas', eventType: 'reserva.confirmada' },
        { id: 'a2', title: 'Recibo pendiente', body: 'Mensual ilimitado, 89 €.', category: 'pagos', eventType: 'pago.pendiente', leido: true },
      ],
    });
    await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
    await page.goto(`/portal/${SLUG}${ruta}`);
    await expect(page.locator('.student-app[data-capa="nueva"]')).toBeAttached({ timeout: 60_000 });
    await expect(page.locator('main')).toBeVisible({ timeout: 60_000 });
    // La tienda es la pestaña «Bonos» del estudio; el método de pago es «de la cuenta» y lleva sus cuatro pestañas.
    if (nombre === 'tienda' || nombre === 'perfil-pago') await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(1);
    else await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0);
    // Las interiores no repiten la cabecera del estudio; la ficha de clase abre con su foto.
    if (nombre !== 'ficha-clase' && nombre !== 'tienda') await expect(page.locator('.shell[data-interior]')).toBeAttached();
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.clock.runFor(1500);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true });
    if (andamiaje.sinMockear().length) console.log(nombre, 'sin mockear:', andamiaje.sinMockear().join(', '));
  });
}

test('diseño nuevo · inicio como la referencia: solo «Mensaje» en la cabecera y el resto tras la «i»', async ({ page }) => {
  await sembrarSociaCompleta(page, { relojMadrid: true });
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.goto(`/portal/${SLUG}`);
  const cabecera = page.locator('.cabecera-estudio');
  await expect(cabecera.getByRole('link', { name: 'Mensaje' })).toBeVisible({ timeout: 90_000 });
  await expect(cabecera.getByRole('link', { name: 'Tu cuenta' })).toHaveCount(0);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.clock.runFor(1500);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/inicio.png` });
  await page.getByRole('button', { name: /^Más opciones/ }).click();
  const hoja = page.getByRole('dialog');
  await expect(hoja.getByRole('link', { name: 'Tu cuenta' })).toBeVisible();
  await expect(hoja.getByRole('link', { name: /^Notificaciones/ })).toBeVisible();
  await page.clock.runFor(1500);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/inicio-info.png` });
});

// Hay iPhones cuyo ICU formatea `en-CA` como «12/16/2026»: el horario salía entero «HOY NaN».
test('diseño nuevo · los días del horario con un aparato que formatea en-CA a la americana', async ({ page }) => {
  await sembrarSociaCompleta(page, { relojMadrid: true });
  await page.addInitScript(() => {
    localStorage.setItem('tentare:capa-global', '1');
    Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
      construct: (T, [l, o]) => new T(l === 'en-CA' || l === 'sv-SE' ? 'en-US' : l, o),
      apply: (T, _t, [l, o]) => new T(l === 'en-CA' || l === 'sv-SE' ? 'en-US' : l, o),
    });
  });
  await page.goto(`/portal/${SLUG}/reservar`);
  const dias = page.getByRole('tablist', { name: 'Día' }).getByRole('tab');
  // Semana natural (lunes primero): «hoy» es la elegida, no necesariamente la primera.
  await expect(page.getByRole('tablist', { name: 'Día' }).getByRole('tab', { selected: true })).toHaveAccessibleName(/^Hoy \d{1,2}/, { timeout: 90_000 });
  await expect(dias.first()).toHaveAccessibleName(/^(Hoy|lunes) \d{1,2}/);
  await expect(dias.last()).not.toHaveAccessibleName(/NaN/);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.clock.runFor(1500);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/dias-en-ca.png` });
});

test('diseño nuevo · la pestaña Membresías es la tienda, y Mi plan está tras la «i»', async ({ page }) => {
  await sembrarSociaCompleta(page, { relojMadrid: true });
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.goto(`/portal/${SLUG}/comprar`);
  const bonos = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Membresías' });
  await expect(bonos).toHaveAttribute('href', `/portal/${SLUG}/comprar`, { timeout: 90_000 });
  await expect(bonos).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: /^Más opciones/ }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Mis membresías' }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/bonos$`), { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Mis membresías' })).toBeVisible({ timeout: 60_000 });
  // Mi plan lleva las cuatro pestañas de la cuenta, como la referencia; ya no las del estudio.
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Cuenta' })).toHaveAttribute('aria-current', 'page');
  await page.clock.runFor(1500);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/mi-plan-aparte.png` });
});
