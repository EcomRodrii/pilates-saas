import { test, expect, type Page } from '@playwright/test';
import { SLUG, montarReferencia } from './referencia-datos';

// Asistencia lleva a dos controles DISTINTOS y los dos tienen que existir: borrar la cuenta de Tentare (en Cuenta) y pedir
// al estudio que borre sus datos (en «Privacidad y datos» de ese estudio). Se llega hasta la confirmación y no se envía
// nada: se cuentan los POST.

const captura = (page: Page, nombre: string) =>
  process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, animations: 'disabled' }) : Promise.resolve();

async function preparar(page: Page) {
  await montarReferencia(page);
  // La regresión de CI corre con la capa apagada: se enciende aquí. Con E2E_CAPA_DEFECTO=1 se prueba la de serie, sin tocarla.
  if (!process.env.E2E_CAPA_DEFECTO) await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  const envios: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /cuenta\/borrar|solicitud-derechos/.test(r.url())) envios.push(r.url()); });
  await page.goto('/app/cuenta/asistencia', { waitUntil: 'domcontentloaded' });
  return envios;
}

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 402, height: 874 } });

test('Asistencia → «Borrar mi cuenta» de Cuenta, hasta la confirmación', async ({ page }) => {
  const envios = await preparar(page);
  // Las respuestas vienen abiertas, como en la referencia.
  await expect(page.getByText('¿Cómo borro mi cuenta de Tentare?')).toBeVisible({ timeout: 60_000 });
  // «Versión de la aplicación», como la referencia; en la web no hay versión instalada que copiar.
  await expect(page.getByTestId('version-app')).toContainText('Estás en la versión web: siempre es la más reciente.');
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/asistencia.png`, fullPage: true });
  await page.getByRole('link', { name: 'Ir a «Borrar mi cuenta»' }).click();
  await expect(page).toHaveURL(/\/app\/cuenta\/borrar$/, { timeout: 60_000 });
  await expect(page.getByLabel(/para confirmar/)).toBeInViewport({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeDisabled();
  await captura(page, 'confirmar-borrar-cuenta');
  expect(envios).toEqual([]);
});

test('Asistencia → solicitud al estudio, hasta la confirmación', async ({ page }) => {
  const envios = await preparar(page);
  // Las respuestas vienen abiertas, como en la referencia.
  await expect(page.getByText('¿Cómo pido a mi estudio que borre mis datos?')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Privacidad y datos en Tentare' }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil/privacidad$`), { timeout: 60_000 });
  await page.getByRole('button', { name: 'Solicitar la eliminación de mis datos', exact: true }).click({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: '¿Pedir que eliminen tus datos?' });
  await expect(hoja).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
  await captura(page, 'confirmar-solicitud-estudio');
  expect(envios).toEqual([]);
});

// El recorrido entero en la pantalla de la cuenta, con el borrado SIMULADO: nada llega a Supabase ni al servidor.
test('Borrar mi cuenta: sin la palabra no sale nada; con ella se borra una vez y se sale, sin pedir nada al estudio', async ({ page }) => {
  // Se registra antes que el andamiaje (que vuelve a sembrar la sesión en cada carga): anota lo que quedaba al cargar.
  await page.addInitScript(() => {
    const cargas = JSON.parse(sessionStorage.getItem('cargas') ?? '[]') as unknown[];
    cargas.push({ ruta: location.pathname, sesion: localStorage.getItem('sb-portal-auth') !== null, ultimo: localStorage.getItem('tentare-app-ultimo-estudio') });
    sessionStorage.setItem('cargas', JSON.stringify(cargas));
  });
  await preparar(page);
  const borrados: unknown[] = [];
  const solicitudes: string[] = [];
  const cierres: string[] = [];
  let falla = true;
  await page.route('**/api/public/cuenta/borrar', (r) => {
    borrados.push(r.request().postDataJSON());
    return r.fulfill(falla
      ? { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'No hemos podido borrar tu cuenta.' }) }
      : { status: 200, contentType: 'application/json', body: JSON.stringify({ borrada: true }) });
  });
  await page.route('**/auth/v1/logout*', (r) => {
    cierres.push(r.request().method());
    return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  });
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('solicitud-derechos')) solicitudes.push(r.url()); });

  await page.goto('/app/cuenta/borrar', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.setItem('tentare-app-ultimo-estudio', 'otro-estudio'));
  const campo = page.getByLabel(/para confirmar/);
  const boton = page.getByRole('button', { name: 'Borrar mi cuenta' });
  await expect(boton).toBeDisabled({ timeout: 60_000 });
  await boton.click({ force: true });
  await campo.fill('BORRA');
  await expect(boton).toBeDisabled();
  await campo.press('Enter');
  expect(borrados).toEqual([]);

  // Si el servidor dice que no, se ve, no se sale y se puede reintentar.
  await campo.fill('BORRAR');
  await boton.click();
  await expect(page.getByRole('alert').filter({ hasText: 'No hemos podido borrar tu cuenta.' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/cuenta\/borrar$/);
  expect(cierres).toEqual([]);

  falla = false;
  await boton.click();
  await expect.poll(() => page.evaluate(() => {
    const cargas = JSON.parse(sessionStorage.getItem('cargas') ?? '[]') as { ruta: string; sesion: boolean; ultimo: string | null }[];
    return cargas.find((c) => c.ruta === '/app' && !c.sesion) ?? null;
  }).catch(() => null), { timeout: 60_000 }).toEqual({ ruta: '/app', sesion: false, ultimo: null });
  expect(borrados).toEqual([{ confirmacion: 'BORRAR' }, { confirmacion: 'BORRAR' }]);
  expect(cierres.length).toBeGreaterThan(0);
  expect(solicitudes).toEqual([]);
});
