import { test, expect, type Page, type Route } from '@playwright/test';
// Documentos adicionales de la firma de acuerdos (fase 2): la propietaria crea uno con ámbito por tipo de clase,
// el formulario no deja guardar un ámbito vacío y archivar lo marca. Todo mockeado: no toca datos reales.
const AUTH_UID = 'auth-e2e-duena'; const STUDIO_ID = 'studio-test'; const KEY = 'sb-example-auth-token';
const STUDIO_ROW = { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'duena@example.com', moneda: 'EUR', nif: 'B00000000', plan: 'ESTUDIO', subscription_status: 'active' };
const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

test('documentos adicionales: crear, editar, archivar', async ({ page }: { page: Page }) => {
  const lista: Record<string, unknown>[] = [];
  const envios: unknown[] = [];
  await page.route('**/api/**', r => json(r, {}));
  await page.route('**/api/layout**', r => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', r => json(r, { bloqueado: false }));
  await page.route('**/api/theme**', r => json(r, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/api/configuracion/plantillas-acuerdos', async r => {
    const m = r.request().method();
    if (m === 'GET') return json(r, { plantillas: lista, sinMigracion: false });
    const b = r.request().postDataJSON(); envios.push([m, b]);
    if (m === 'POST') { lista.push({ id: 'p1', activa: true, tipos_clase_ids: b.tiposClaseIds, nombre: b.nombre, texto: b.texto, modo: b.modo, obligatoria: b.obligatoria }); return json(r, { plantilla: lista[0] }, 201); }
    const p = lista.find(x => x.id === b.id)!; if ('activa' in b) p.activa = b.activa; else Object.assign(p, { nombre: b.nombre, texto: b.texto, modo: b.modo, obligatoria: b.obligatoria, tipos_clase_ids: b.tiposClaseIds });
    return json(r, { plantilla: p });
  });
  await page.route('**/rest/v1/**', r => json(r, []));
  await page.route('**/rest/v1/studios**', r => json(r, STUDIO_ROW));
  await page.route('**/rest/v1/tipos_clase**', r => json(r, [{ id: 't1', studio_id: STUDIO_ID, nombre: 'Reformer', color: '#000', duracion_minutos: 50 }, { id: 't2', studio_id: STUDIO_ID, nombre: 'Mat', color: '#111', duracion_minutos: 50 }]));
  await page.route('**/rest/v1/rpc/current_studio_id', r => json(r, STUDIO_ID));
  await page.addInitScript(([k, u]) => localStorage.setItem(k, JSON.stringify({ access_token: 'x', refresh_token: 'y', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer', user: { id: u, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } })), [KEY, AUTH_UID] as const);

  await page.goto('/configuracion?tab=altas#firma-de-acuerdos');
  await expect(page.getByRole('heading', { name: 'Documentos adicionales' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Todavía no has añadido ninguno.')).toBeVisible();

  await page.getByRole('button', { name: 'Añadir documento' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Normas Reformer');
  await page.getByLabel('Texto que firman', { exact: true }).last().fill('Uso correcto de máquinas.');
  await page.getByLabel('Solo estos tipos de clase').check();
  await page.getByRole('button', { name: 'Guardar documento' }).click();
  await expect(page.getByText('Elige al menos un tipo de clase')).toBeVisible();
  await page.getByLabel('Reformer').check();
  await expect(page.getByText('Elige al menos un tipo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar documento' }).click();
  await expect(page.getByText('Normas Reformer')).toBeVisible();
  await expect(page.getByText('Reformer · Obligatorio · Una sola vez')).toBeVisible();

  await page.getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByText('Normas Reformer (archivado)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reactivar' })).toBeVisible();
  expect(envios).toEqual([
    ['POST', { nombre: 'Normas Reformer', texto: 'Uso correcto de máquinas.', modo: 'una_vez', obligatoria: true, tiposClaseIds: ['t1'] }],
    ['PATCH', { id: 'p1', activa: false }],
  ]);
});
