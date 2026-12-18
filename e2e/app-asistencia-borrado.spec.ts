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
  await page.getByText('¿Cómo borro mi cuenta de Tentare?').click({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Ir a «Borrar mi cuenta»' }).click();
  await expect(page).toHaveURL(/\/app\/cuenta#borrar-cuenta$/, { timeout: 60_000 });
  const boton = page.getByRole('button', { name: 'Borrar mi cuenta' });
  await expect(boton).toBeInViewport({ timeout: 60_000 });
  await boton.click();
  await expect(page.getByLabel(/para confirmar/)).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeDisabled();
  await captura(page, 'confirmar-borrar-cuenta');
  expect(envios).toEqual([]);
});

test('Asistencia → solicitud al estudio, hasta la confirmación', async ({ page }) => {
  const envios = await preparar(page);
  await page.getByText('¿Cómo pido a mi estudio que borre mis datos?').click({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Privacidad y datos en Tentare' }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil/privacidad$`), { timeout: 60_000 });
  await page.getByRole('button', { name: 'Solicitar la eliminación de mis datos', exact: true }).click({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: '¿Pedir que eliminen tus datos?' });
  await expect(hoja).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
  await captura(page, 'confirmar-solicitud-estudio');
  expect(envios).toEqual([]);
});
