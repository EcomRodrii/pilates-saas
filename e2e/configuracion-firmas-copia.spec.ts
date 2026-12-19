import { test, expect, type Page, type Route } from '@playwright/test';

// «Firmas recibidas» · copia para imprimir (fase 3c): la propietaria abre una firma y pide la copia; se pide al
// servidor con su sesión y se abre en otra pestaña. Todo mockeado, sin datos reales.

const AUTH_UID = 'auth-e2e-duena'; const STUDIO_ID = 'studio-test'; const KEY = 'sb-example-auth-token';
const STUDIO_ROW = { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'duena@example.com', moneda: 'EUR', nif: 'B00000000', plan: 'ESTUDIO', subscription_status: 'active', firma_acuerdos_hash: 'h1' };
const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
const TRAZO = [[[100, 500], [500, 200], [900, 600]]];

async function panel(page: Page) {
  await page.route('**/api/**', r => json(r, {}));
  await page.route('**/api/layout**', r => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', r => json(r, { bloqueado: false }));
  await page.route('**/api/theme**', r => json(r, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/api/configuracion/plantillas-acuerdos', r => json(r, { plantillas: [], sinMigracion: false }));
  await page.route('**/rest/v1/**', r => json(r, []));
  await page.route('**/rest/v1/studios**', r => json(r, STUDIO_ROW));
  await page.route('**/rest/v1/firmas_acuerdos**', r => {
    const unica = (r.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const fila = { id: 'f1', texto_hash: 'h1', sesion_id: null, firmado_en: '2026-12-10T10:00:00Z', plantilla_id: null, socios: { nombre: 'Ana', apellidos: 'Pérez' } };
    return json(r, unica ? { trazo: TRAZO } : [fila]);
  });
  await page.route('**/rest/v1/acuerdos_firma_versiones**', r => json(r, { texto: 'Texto que se firmó.' }));
  await page.route('**/rest/v1/rpc/current_studio_id', r => json(r, STUDIO_ID));
  await page.addInitScript(([k, u]) => localStorage.setItem(k, JSON.stringify({ access_token: 'x', refresh_token: 'y', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user: { id: u, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } })), [KEY, AUTH_UID] as const);
}

async function abrirFirma(page: Page) {
  await page.goto('/configuracion?tab=altas#firma-de-acuerdos');
  await page.getByRole('button', { name: 'Ver firmas' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /Ana Pérez/ }).click();
}

test('la propietaria abre la copia imprimible de una firma en otra pestaña', async ({ page, context }) => {
  await panel(page);
  let pedidas = 0;
  await page.route('**/api/configuracion/firmas-acuerdos/f1/imprimir', r => {
    pedidas++;
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><h1>Acuerdos del estudio</h1><p>Texto que se firmó.</p></body></html>' });
  });
  await abrirFirma(page);
  const nueva = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Copia para imprimir o guardar en PDF' }).click();
  const copia = await nueva;
  await expect(copia.getByText('Texto que se firmó.')).toBeVisible();
  expect(pedidas).toBe(1);
});

test('⚠️ si el servidor falla, lo dice y no deja una pestaña en blanco', async ({ page, context }) => {
  await panel(page);
  let pedidas = 0;
  await page.route('**/api/configuracion/firmas-acuerdos/f1/imprimir', r => { pedidas++; return json(r, { error: 'No se ha podido preparar la copia.' }, 500); });
  await abrirFirma(page);
  const nueva = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Copia para imprimir o guardar en PDF' }).click();
  const abierta = await nueva;
  await expect(page.getByRole('alert').filter({ hasText: 'No hemos podido preparar la copia' })).toBeVisible();
  await expect.poll(() => abierta.isClosed()).toBe(true);
  expect(pedidas).toBe(1);
});
