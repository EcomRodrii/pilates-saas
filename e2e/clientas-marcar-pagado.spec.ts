import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// «Marcar pagado» desde la lista de Clientes: pregunta cómo, lo manda al servidor y no da por cobrado un «no».

async function abrir(page: Page, status: number, cuerpo: unknown) {
  await montar(page);
  const peticiones: { reciboIds: string[]; metodo: string }[] = [];
  await page.route('**/api/cobros/marcar-cobrado', (route) => {
    peticiones.push(route.request().postDataJSON());
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });
  });
  await ir(page, 'clientas');
  const boton = page.getByRole('button', { name: 'Marcar pagado a Laura Martín' });
  await boton.click({ timeout: 60_000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Bizum' }).click();
  return { peticiones, boton };
}

test.setTimeout(120_000);

test('con un sí del servidor, el botón desaparece', async ({ page }) => {
  const { peticiones, boton } = await abrir(page, 200, { resultados: [{ reciboId: 'rec-2', resultado: 'aplicada', selladoOk: true }] });
  await expect(boton).toHaveCount(0);
  expect(peticiones.length).toBeGreaterThan(0);
  expect(peticiones[0]).toMatchObject({ reciboIds: ['rec-2'], metodo: 'BIZUM' });
});

test('con un no, se dice el motivo y sigue pendiente', async ({ page }) => {
  const { peticiones, boton } = await abrir(page, 403, { error: 'Tu rol no puede registrar cobros' });
  await expect(page.getByRole('alert').filter({ hasText: 'Tu rol no puede registrar cobros' })).toBeVisible({ timeout: 15_000 });
  await expect(boton).toBeVisible();
  expect(peticiones.length).toBeGreaterThan(0);
});

test('la fecha del cobro que se elige es la que se manda', async ({ page }) => {
  await montar(page);
  const cuerpos: { fechaCobro?: string }[] = [];
  await page.route('**/api/cobros/marcar-cobrado', (route) => {
    cuerpos.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ resultados: [{ reciboId: 'rec-2', resultado: 'aplicada', selladoOk: true }] }) });
  });
  await ir(page, 'clientas');
  await page.getByRole('button', { name: 'Marcar pagado a Laura Martín' }).click({ timeout: 60_000 });
  const dialogo = page.getByRole('dialog');
  const fecha = dialogo.getByLabel('Fecha del cobro');
  const hoy = await fecha.inputValue();
  const antes = new Date(Date.parse(hoy) - 20 * 86_400_000).toISOString().slice(0, 10);
  await fecha.fill(antes);
  await expect(dialogo.getByText('No se apunta en la caja de hoy')).toBeVisible();
  await dialogo.getByRole('button', { name: 'Efectivo' }).click();
  await expect.poll(() => cuerpos.length).toBe(1);
  expect(cuerpos[0].fechaCobro).toBe(antes);
});

// El caso de soporte: un proporcional que no se ha cobrado entraba como cobrado junto con la mensualidad.
test('con varios recibos, el que se quita no se marca', async ({ page }) => {
  await montar(page);
  const base = {
    studio_id: 'studio-e2e', socio_id: 'soc-2', suscripcion_id: 'sus-2', estado: 'PENDIENTE', fecha_vencimiento: '2026-01-01',
    fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0, metodo_cobro: null,
  };
  await page.route('**/rest/v1/recibos**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([
      { ...base, id: 'rec-cuota', concepto: 'Mensualidad', importe: 45 },
      { ...base, id: 'rec-parte', concepto: 'Parte proporcional', importe: 19.5 },
    ]),
  }));
  const peticiones: { reciboIds: string[] }[] = [];
  await page.route('**/api/cobros/marcar-cobrado', (route) => {
    peticiones.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ resultados: [{ reciboId: 'rec-cuota', resultado: 'aplicada', selladoOk: true }] }) });
  });
  await ir(page, 'clientas');
  await page.getByRole('button', { name: 'Marcar pagado a Laura Martín' }).click({ timeout: 60_000 });
  const dialogo = page.getByRole('dialog');
  await expect(dialogo.getByText('Se marcan 2 de 2')).toBeVisible();

  // Sin ninguno marcado no se puede cobrar.
  await dialogo.getByRole('checkbox', { name: /Mensualidad/ }).uncheck();
  await dialogo.getByRole('checkbox', { name: /Parte proporcional/ }).uncheck();
  await expect(dialogo.getByRole('button', { name: 'Bizum' })).toBeDisabled();

  await dialogo.getByRole('checkbox', { name: /Mensualidad/ }).check();
  await expect(dialogo.getByText('Se marca 1 de 2')).toBeVisible();
  if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA });
  await dialogo.getByRole('button', { name: 'Bizum' }).click();
  await expect.poll(() => peticiones.map((p) => p.reciboIds)).toEqual([['rec-cuota']]);
});
