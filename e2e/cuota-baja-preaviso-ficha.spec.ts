import { test, expect, type Page, type Route } from '@playwright/test';

// ROOM 58 · Clientes → ficha → Cancelar suscripción en una cuota CON preaviso: antes de confirmar enseña si entra en plazo, la
// fecha efectiva y el último cobro; al confirmar pide al servidor la baja con el mismo cálculo. Red simulada con datos
// ficticios: prueba lo que enseña el panel y qué pide, NO el cálculo del plazo (lo prueban las pruebas SQL de CI).

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';
const STUDIO_ROW = { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'cloe@example.com', moneda: 'EUR' };
const SOCIO = { id: 'soc-1', studio_id: STUDIO_ID, nombre: 'Ana', apellidos: 'Gil', email: 'ana@example.com', telefono: null, activo: true, fecha_alta: '2026-01-10T09:00:00+00:00', campos_extra: {} };

// Las respuestas simuladas son de enero de 2027: el reloj del navegador y el ciclo de la cuota se fijan ahí, para que la
// prueba no dependa del día en que corra. Antes de la fecha límite (25) para «en plazo»; después, para «fuera de plazo».
const EN_ENERO = '2027-01-10T11:00:00Z';
const PASADO_EL_LIMITE = '2027-01-28T11:00:00Z';
const FIN = '2027-01-31';
const PLAN = (preaviso: number | null) => ({
  id: 'plan-mix', studio_id: STUDIO_ID, nombre: 'Mix 4', descripcion: null, precio: 69, tipo: 'MENSUAL', sesiones: null, validez_dias: null,
  limite_semanal: null, activo: true, baja_preaviso_dias: preaviso,
});
const SUS = {
  id: 'sus-1', studio_id: STUDIO_ID, socio_id: 'soc-1', plan_id: 'plan-mix', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: FIN,
  sesiones_restantes: null, stripe_subscription_id: null, baja_al_vencer: false,
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EN_PLAZO = { aplica: true, preavisoDias: 7, enPlazo: true, siguienteCobro: '2027-02-01', fechaLimite: '2027-01-25', fechaEfectiva: '2027-01-31', ultimoCobro: '2027-01-01', cobroPendiente: false, yaProgramada: false };
const FUERA = { ...EN_PLAZO, enPlazo: false, fechaEfectiva: '2027-02-28', ultimoCobro: '2027-02-01' };

async function montar(page: Page, preaviso: number | null, respuesta: unknown, ahora = EN_ENERO) {
  await page.clock.setFixedTime(new Date(ahora));
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);
  const acciones: string[] = [];
  const escriturasDirectas: string[] = [];
  await page.route('**/api/**', (r) => json(r, {}));
  await page.route('**/rest/v1/**', (r) => json(r, []));
  await page.route('**/api/layout**', (r) => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', (r) => json(r, { bloqueado: false }));
  await page.route('**/api/theme**', (r) => json(r, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/studios**', (r) => json(r, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => json(r, STUDIO_ID));
  await page.route('**/rest/v1/socios**', (r) => json(r, [SOCIO]));
  await page.route('**/rest/v1/planes_tarifa**', (r) => json(r, [PLAN(preaviso)]));
  await page.route('**/rest/v1/suscripciones**', (r) => {
    if (r.request().method() !== 'GET') { escriturasDirectas.push(`${r.request().method()} ${r.request().postData() ?? ''}`); return json(r, [], 204); }
    return json(r, [SUS]);
  });
  await page.route((u) => u.pathname === '/api/suscripciones/baja-preaviso', (r) => {
    const cuerpo = r.request().postDataJSON() as { suscripcionId: string; accion: string };
    acciones.push(`${cuerpo.accion}:${cuerpo.suscripcionId}`);
    return json(r, cuerpo.accion === 'confirmar' ? { ...(respuesta as object), confirmada: true } : respuesta);
  });
  await page.route((u) => u.pathname === '/api/suscripciones/baja-reservas', (r) => json(r, { reservas: [{ inicio: '2027-03-02T09:00:00Z', claseFija: false }] }));
  await page.goto('/clientas/soc-1');
  await expect(page.getByText('Ana Gil')).toBeVisible({ timeout: 30_000 });
  return { acciones, escriturasDirectas };
}

test('en plazo: enseña plazo, fecha efectiva y último cobro ANTES de confirmar, y al confirmar pide la baja al servidor', async ({ page }) => {
  const { acciones, escriturasDirectas } = await montar(page, 7, EN_PLAZO);
  await page.getByRole('button', { name: 'Cancelar suscripción' }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toContainText('Entra en plazo: 7 días antes del cobro del 1 de febrero de 2027', { timeout: 30_000 });
  await expect(dialogo).toContainText('La baja es efectiva el 31 de enero de 2027');
  await expect(dialogo).toContainText('El último cobro es el del 1 de enero de 2027');
  await expect(dialogo).toContainText('Hasta entonces sigue con su plaza');
  // Solo se ha calculado: nada confirmado ni escrito.
  expect(acciones).toEqual(['previsualizar:sus-1']);
  expect(escriturasDirectas).toHaveLength(0);

  // I-025: lo que queda reservado después se ve antes de confirmar.
  await expect(dialogo).toContainText('Reservas después de esa fecha: 1');
  await dialogo.getByRole('button', { name: /^Dar de baja el 31/ }).click();
  await expect.poll(() => acciones.length, { timeout: 10_000 }).toBe(2);
  expect(acciones[1]).toBe('confirmar:sus-1');
  await expect(page.getByText('Baja efectiva el 31 de enero de 2027')).toBeVisible();
  // La baja con preaviso NO se escribe a mano desde el navegador: la fija el servidor.
  expect(escriturasDirectas).toHaveLength(0);
});

test('fuera de plazo: dice que se aplica el siguiente ciclo, con un cobro más y sin segunda renovación', async ({ page }) => {
  const { acciones } = await montar(page, 7, FUERA, PASADO_EL_LIMITE);
  await page.getByRole('button', { name: 'Cancelar suscripción' }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toContainText('Fuera de plazo: el último día para avisar era el 25 de enero de 2027', { timeout: 30_000 });
  await expect(dialogo).toContainText('se cobra una vez más el 1 de febrero de 2027 y la baja es efectiva el 28 de febrero de 2027');
  await expect(dialogo).toContainText('Sin cobros extra ni segunda renovación');
  // I-039: la cabecera y el botón dicen la misma fecha, y no prometen que no habrá cobros.
  await expect(dialogo).toContainText(/reservando hasta el 28/);
  await expect(dialogo).not.toContainText('No se generarán cobros nuevos');
  await expect(dialogo.getByRole('button', { name: /^Dar de baja el 28/ })).toBeEnabled();
  expect(acciones).toEqual(['previsualizar:sus-1']);
});

test('sin preaviso configurado (apagado de serie) no se llama a la ruta de preaviso', async ({ page }) => {
  const { acciones } = await montar(page, null, { aplica: false });
  await page.getByRole('button', { name: 'Cancelar suscripción' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(acciones).toHaveLength(0);
});
