import { test, expect, type Page, type Route } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// Pausa de membresía: lo que ve el estudio en la ficha y la alumna en su app. El servidor se simula: aquí se mira qué se
// le manda, que la pantalla solo cambia cuando él contesta, y que un «no» se dice. Las reglas de verdad (cobros,
// bloqueo de reservas) se prueban contra Postgres en supabase/tests/pausas-membresia.test.ts.

test.use({ timezoneId: 'Europe/Madrid', serviceWorkers: 'block' });
test.describe.configure({ timeout: 150_000 });

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const HOY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const abierta = { id: 'pau-1', desde: HOY, vuelveEl: null, cuotaMensual: 20, cobroAutomatico: false, cobrarDesde: HOY, estado: 'ACTIVA', finalizadaEl: null, creadaEn: `${HOY}T08:00:00Z` };

/** Lo que contesta `simular` para una pausa (forma del contrato §4); `dentro` = reservas que se cancelarían. */
function simulacion(dentro: { id: string; inicio: string }[]) {
  return {
    version_contrato: 1, accion: 'pausa', modo: 'crear', posible: null, importe_ahora: { total: 0, desglose: [] },
    ultimo_cargo: null, proximo_cargo: null, ultimo_acceso: null, ancla: null, saldo: null,
    reservas: { compatibles: [], incompatibles: dentro.map(r => ({ ...r, motivo: 'DENTRO_DE_LA_PAUSA' })) },
    motivos: [], no_predecible: [{ campo: 'posible', codigo: 'LA_PAUSA_LA_VALIDA_LA_BASE_AL_CONFIRMAR' }],
    confirmar: { reservasEsperadas: dentro.map(r => r.id) },
  };
}

async function ficha(page: Page, opts: {
  pausas?: unknown[]; escritura?: { status: number; body: unknown }; conClase?: boolean;
  /** Reservas que la simulación dice que se cancelan, según cuántas escrituras ha habido ya. */
  reservasDentro?: (escrituras: number) => { id: string; inicio: string }[];
} = {}) {
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, ['sb-example-auth-token', AUTH_UID] as const);
  const escrituras: { metodo: string; body: Record<string, unknown> | null }[] = [];
  let pausas = opts.pausas ?? [];
  await page.route('**/api/**', r => json(r, {}));
  await page.route('**/rest/v1/**', r => json(r, []));
  await page.route('**/api/layout**', r => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', r => json(r, { bloqueado: false }));
  await page.route('**/rest/v1/studios**', r => json(r, { id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: AUTH_UID, email: 'duena@example.com', moneda: 'EUR' }));
  await page.route('**/rest/v1/rpc/current_studio_id', r => json(r, STUDIO_ID));
  await page.route('**/rest/v1/socios**', r => json(r, [{ id: 'soc-1', studio_id: STUDIO_ID, nombre: 'Ana', apellidos: 'Gil', email: 'ana@example.com', telefono: null, activo: true, fecha_alta: `${HOY}T09:00:00+00:00`, campos_extra: {} }]));
  await page.route('**/rest/v1/planes_tarifa**', r => json(r, [{ id: 'plan-cuota', studio_id: STUDIO_ID, nombre: 'Cuota mensual', descripcion: null, precio: 45, tipo: 'MENSUAL', sesiones: null, validez_dias: null, limite_semanal: 2, periodicidad_meses: 1, matricula: 0, activo: true }]));
  await page.route('**/rest/v1/suscripciones**', r => json(r, [{ id: 'sus-1', studio_id: STUDIO_ID, socio_id: 'soc-1', plan_id: 'plan-cuota', estado: 'ACTIVA', fecha_inicio: HOY, fecha_fin: '2030-01-01', sesiones_restantes: null, stripe_subscription_id: null }]));
  const simulaciones: Record<string, unknown>[] = [];
  await page.route('**/api/socios/soc-1/pausa', r => {
    const metodo = r.request().method();
    if (metodo === 'GET') return json(r, { pausas, cuotaPorDefecto: 20, conMetodo: false });
    // La simulación (§4) solo lee: no cuenta como escritura y devuelve lo que diría el servidor.
    const cuerpo = metodo === 'DELETE' ? null : r.request().postDataJSON() as Record<string, unknown>;
    if (cuerpo?.simular === true) {
      simulaciones.push(cuerpo);
      return json(r, simulacion(opts.reservasDentro?.(escrituras.length) ?? []));
    }
    escrituras.push({ metodo, body: metodo === 'DELETE' ? null : r.request().postDataJSON() as Record<string, unknown> });
    if (opts.escritura) return json(r, opts.escritura.body, opts.escritura.status);
    pausas = metodo === 'DELETE' ? [] : [abierta];
    return json(r, { ok: true, id: 'pau-1', reservas: { canceladas: 0, sinCancelar: 0 } });
  });
  if (opts.conClase) {
    const manana = new Date(Date.now() + 86_400_000).toISOString();
    await page.route('**/rest/v1/sesiones**', r => json(r, [{ id: 'ses-1', studio_id: STUDIO_ID, tipo_clase_id: 'tip-1', sala_id: null, instructor_id: null, inicio: manana, fin: manana, aforo_maximo: 8, cancelada: false }]));
    await page.route('**/rest/v1/suscripciones**', r => json(r, [{ id: 'sus-1', studio_id: STUDIO_ID, socio_id: 'soc-1', plan_id: 'plan-cuota', estado: 'PAUSADA', fecha_inicio: HOY, fecha_fin: '2030-01-01', sesiones_restantes: null, stripe_subscription_id: null }]));
  }
  await page.goto('/clientas/soc-1');
  await expect(page.getByText('Ana Gil').first()).toBeVisible({ timeout: 60_000 });
  return { escrituras, simulaciones };
}

test('pausar con la cuota que propone el estudio, y terminarla', async ({ page }) => {
  const { escrituras } = await ficha(page);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click({ timeout: 30_000 });
  const dialogo = page.getByTestId('dialogo-pausa');
  await expect(dialogo.getByLabel('Importe al mes (€)')).toHaveValue('20');
  await expect(dialogo).toContainText('No tiene tarjeta ni cuenta guardada');
  await dialogo.getByRole('button', { name: 'Pausar', exact: true }).click();

  const estado = page.getByTestId('estado-pausa');
  await expect(estado).toContainText('Membresía en pausa', { timeout: 15_000 });
  await expect(estado).toContainText('20 € al mes de mantenimiento');
  expect(escrituras).toHaveLength(1);
  expect(escrituras[0].metodo).toBe('POST');
  expect(escrituras[0].body).toMatchObject({ desde: HOY, vuelveEl: null, cuotaMensual: 20, cobroAutomatico: false });
  expect(String(escrituras[0].body!.id)).toMatch(/^pau-/);

  await estado.getByRole('button', { name: 'Terminar pausa' }).click();
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await expect(estado).toHaveCount(0, { timeout: 15_000 });
  expect(escrituras.map(e => e.metodo)).toEqual(['POST', 'DELETE']);
});

test('si el servidor dice que no, se dice y la ficha no se da por pausada', async ({ page }) => {
  const { escrituras } = await ficha(page, { escritura: { status: 409, body: { error: 'No tiene ningún plan que pausar.' } } });
  await page.getByRole('button', { name: 'Pausar', exact: true }).click({ timeout: 30_000 });
  const dialogo = page.getByTestId('dialogo-pausa');
  await dialogo.getByText('Sin cobrar').click();
  await dialogo.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(dialogo.getByRole('alert')).toHaveText('No tiene ningún plan que pausar.');
  expect(escrituras.length).toBeGreaterThan(0);
  expect(escrituras[0].body).toMatchObject({ cuotaMensual: null, cobroAutomatico: false });
  await expect(page.getByTestId('estado-pausa')).toHaveCount(0);
});

test('al reservarle estando en pausa, se dice que está en pausa y no que no tiene plan', async ({ page }) => {
  await ficha(page, { pausas: [abierta], conClase: true });
  await expect(page.getByTestId('estado-pausa')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Reservar', exact: true }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toContainText('Tiene la membresía en pausa');
  await expect(dialogo.getByRole('button', { name: /En pausa/ })).toBeDisabled();
  await expect(dialogo).not.toContainText('clase suelta');
});

test('el cliente ve su pausa en Mi plan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sembrarSociaCompleta(page, {
    relojMadrid: true, bono: null, cuota: true,
    ajustar: f => { (f.socia as Record<string, unknown>).pausa = { desde: '2026-08-01', vuelveEl: '2026-10-01', cuotaMensual: 20, estado: 'ACTIVA' }; },
  });
  await page.goto(`/portal/${SLUG}/bonos`, { waitUntil: 'domcontentloaded' });
  const aviso = page.getByTestId('membresia-en-pausa');
  await expect(aviso).toContainText('Tu membresía está en pausa', { timeout: 60_000 });
  await expect(aviso).toContainText('Vuelves el 01/10/2026');
  await expect(aviso).toContainText('20 € al mes');
});

test('las reservas que se cancelan las dice la simulación del servidor y se confirman tal cual', async ({ page }) => {
  const clase = { id: 'res-1', inicio: `${HOY}T18:00:00+00:00` };
  const { escrituras, simulaciones } = await ficha(page, { reservasDentro: () => [clase] });
  await page.getByRole('button', { name: 'Pausar', exact: true }).click({ timeout: 30_000 });
  const dialogo = page.getByTestId('dialogo-pausa');
  await expect(dialogo.getByTestId('pausa-reservas-a-cancelar')).toContainText('Se cancela su reserva', { timeout: 15_000 });
  expect(simulaciones.length).toBeGreaterThan(0);
  expect(simulaciones.at(-1)).toMatchObject({ desde: HOY, vuelveEl: null, simular: true });
  await dialogo.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(page.getByTestId('estado-pausa')).toContainText('Membresía en pausa', { timeout: 15_000 });
  expect(escrituras).toHaveLength(1);
  expect(escrituras[0].body).toMatchObject({ reservasEsperadas: ['res-1'] });
});

test('si al guardar sus reservas ya no son las simuladas, no se pausa y se vuelve a simular', async ({ page }) => {
  const { escrituras, simulaciones } = await ficha(page, {
    escritura: { status: 409, body: { error: 'Sus reservas en esas fechas han cambiado desde que lo viste. Revísalo y vuelve a confirmar.', codigo: 'SIMULACION_CAMBIADA', reservas: ['res-1', 'res-2'] } },
    reservasDentro: n => (n === 0 ? [] : [{ id: 'res-1', inicio: `${HOY}T18:00:00+00:00` }, { id: 'res-2', inicio: `${HOY}T19:00:00+00:00` }]),
  });
  await page.getByRole('button', { name: 'Pausar', exact: true }).click({ timeout: 30_000 });
  const dialogo = page.getByTestId('dialogo-pausa');
  await expect(dialogo.getByTestId('pausa-sin-reservas')).toBeVisible({ timeout: 15_000 });
  await dialogo.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(dialogo.getByRole('alert')).toContainText('han cambiado');
  expect(escrituras[0].body).toMatchObject({ reservasEsperadas: [] });
  await expect(dialogo.getByTestId('pausa-reservas-a-cancelar')).toContainText('Se cancelan sus 2 reservas', { timeout: 15_000 });
  expect(simulaciones.length).toBeGreaterThan(1);
  await expect(page.getByTestId('estado-pausa')).toHaveCount(0);
});
