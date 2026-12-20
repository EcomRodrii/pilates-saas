import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// «Nueva clase semanal» desde un enlace (`/calendario?recurrentes=1`: tareas y
// guía) y con la hora vacía.
//
// Hasta el 20-dic-2026 era otra ventana con un campo «Duración (min)» que se
// comía el segundo dígito (clamp en el onChange) y una hora vacía que tumbaba la
// pantalla (Sentry JAVASCRIPT-NEXTJS-30). Ahora es el formulario de «Nueva clase»
// repitiéndose: la duración sale de «Empieza»/«Termina», así que aquí se fija que
// el enlace lo abre y que una hora borrada se avisa sin romper nada.
// ─────────────────────────────────────────────────────────────────────────────

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';

const STUDIO_ROW = {
  id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro',
  owner_auth_user_id: AUTH_UID, email: 'cloe@example.com', moneda: 'EUR',
};
const EQUIPO = [{ id: 'ins-1', studio_id: STUDIO_ID, nombre: 'Marta Sanz', activo: true, rol: 'INSTRUCTOR', color: '#F7A6C4' }];
const TIPO_CLASE = { id: 'tc-1', studio_id: STUDIO_ID, nombre: 'Reformer', duracion_min: 50, color: '#F7A6C4' };
const SALAS = [{ id: 'sala-1', studio_id: STUDIO_ID, nombre: 'Sala Reformer', capacidad: 8, color: '#F7A6C4' }];

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function seedSesionDeDuena(page: Page) {
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: uid, email: 'cloe@example.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);
}

async function mockBackend(page: Page) {
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/api/layout**', route =>
    json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route =>
    json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/rest/v1/studios**', route => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/instructores**', route => json(route, EQUIPO));
  await page.route('**/rest/v1/tipos_clase**', route => json(route, [TIPO_CLASE]));
  await page.route('**/rest/v1/salas**', route => json(route, SALAS));
}

async function abrirRecurrentes(page: Page) {
  await page.goto('/calendario?recurrentes=1');
  await expect(page.getByRole('heading', { name: 'Nueva clase semanal' })).toBeVisible({ timeout: 30_000 });
  // «Empezar» llega con «Cada semana» elegido; se sigue con el primer tipo.
  await expect(page.getByTestId('crear-clase-fija')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('empezar-con-tipo').first().click();
}

test('el enlace abre la clase semanal ya repitiéndose, con sus días y su vista previa', async ({ page }) => {
  await mockBackend(page);
  await seedSesionDeDuena(page);
  await abrirRecurrentes(page);
  const cajon = page.getByRole('dialog', { name: 'Nueva clase semanal' });
  // Llega repitiéndose cada semana (y se puede pasar a una sola vez desde aquí).
  await expect(cajon.getByRole('radio', { name: 'Cada semana' })).toHaveAttribute('aria-checked', 'true');
  await expect(cajon.getByRole('group', { name: 'Días de la semana' })).toBeVisible();
  await expect(cajon.getByRole('button', { name: '4 semanas' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cajon.getByTestId('vista-previa-fechas')).toBeVisible();
  await cajon.getByRole('button', { name: '3 meses' }).click();
  await expect(cajon.getByRole('button', { name: '3 meses' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cajon.getByTestId('clases-repeticion')).toHaveText('· 13 clases');
});

// ─────────────────────────────────────────────────────────────────────────────
// La HORA de inicio vacía no puede tumbar la pantalla (Sentry JAVASCRIPT-NEXTJS-30).
//
// Un <input type="time"> que se borra da ''. El generador de series convertía esa
// hora en un instante sin validarla y pedía `.toISOString()` de una fecha
// inválida DURANTE EL RENDER: `RangeError: Invalid time value` y la pantalla
// entera al error boundary — con el diálogo abierto, sin poder ni cerrarlo.
// ─────────────────────────────────────────────────────────────────────────────
test.describe('La hora de inicio vacía se avisa, no rompe la pantalla', () => {
  test('borrar la hora deja el formulario en pie y bloquea el botón', async ({ page }) => {
    await mockBackend(page);
    await seedSesionDeDuena(page);
    await abrirRecurrentes(page);
    const errores: string[] = [];
    page.on('pageerror', e => errores.push(e.message));

    const hora = page.locator('input[type="time"]').first();
    await hora.fill('');

    await expect(page.getByText('Elige la hora de inicio y la de fin.')).toBeVisible();
    await expect(hora).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog', { name: 'Nueva clase semanal' }).getByRole('button', { name: /^Crear( \d+)? clases?$/ })).toBeDisabled();
    // Sigue la pantalla: si el render lanzara, «Nueva clase semanal» habría desaparecido.
    await expect(page.getByRole('heading', { name: 'Nueva clase semanal' })).toBeVisible();
    expect(errores.filter(m => /invalid time value/i.test(m)), 'ningún RangeError de fecha inválida').toEqual([]);
  });

  test('volver a poner una hora válida desbloquea el botón', async ({ page }) => {
    await mockBackend(page);
    await seedSesionDeDuena(page);
    await abrirRecurrentes(page);

    const hora = page.locator('input[type="time"]').first();
    await hora.fill('');
    await expect(page.getByText('Elige la hora de inicio y la de fin.')).toBeVisible();
    await hora.fill('18:30');

    await expect(page.getByText('Elige la hora de inicio y la de fin.')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Crear \d+ clases/ })).toBeEnabled();
  });
});
