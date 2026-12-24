import { test, expect, type Page } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Mi perfil · «Cuenta y seguridad»: lo que se ve y que los cierres de sesión
// llegan de verdad a donde dicen.

const SESIONES = [
  { id: '11111111-1111-4111-8111-111111111111', dispositivo: 'Mac · Chrome', ip: '203.0.113.7', creadaEn: '2026-12-20T09:00:00Z', ultimaEn: '2026-12-22T09:00:00Z', esEsta: true },
  { id: '22222222-2222-4222-8222-222222222222', dispositivo: 'iPhone · Safari', ip: null, creadaEn: '2026-12-01T09:00:00Z', ultimaEn: '2026-12-18T09:00:00Z', esEsta: false },
];

async function preparar(page: Page, datos: unknown) {
  const borradas: string[] = [];
  await montar(page);
  await page.route((u) => u.pathname === '/api/auth/cuenta-seguridad', (r) => {
    if (r.request().method() === 'DELETE') borradas.push(new URL(r.request().url()).searchParams.get('id') ?? '');
    return r.fulfill({ json: r.request().method() === 'DELETE' ? { ok: true } : datos });
  });
  await ir(page, 'mi-perfil');
  await expect(page.getByRole('heading', { name: 'Cuenta y seguridad' })).toBeVisible({ timeout: 30_000 });
  return borradas;
}

test.describe('Panel · Mi perfil', () => {
  test.describe.configure({ timeout: 120_000 });

  test('cierra otra sesión desde la lista, nunca la propia', async ({ page }) => {
    const borradas = await preparar(page, { sesiones: SESIONES, actividad: [{ tipo: 'contrasena_cambiada', detalle: null, en: '2026-12-21T10:00:00Z' }] });
    const lista = page.getByTestId('sesiones-abiertas');
    await expect(lista.getByText('Este dispositivo')).toBeVisible();
    await expect(lista.getByRole('button', { name: /Cerrar la sesión de/ })).toHaveCount(1);
    await expect(page.getByText('Contraseña cambiada')).toBeVisible();
    await lista.getByRole('button', { name: 'Cerrar la sesión de iPhone · Safari' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page.getByText(/como mucho en una hora/)).toBeVisible();
    expect(borradas).toEqual([SESIONES[1].id]);
  });

  test('sin lista de sesiones no inventa ninguna ni enseña actividad', async ({ page }) => {
    await preparar(page, { sesiones: null, actividad: null });
    await expect(page.getByText(/no se puede ver la lista de sesiones/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cerrar las demás sesiones' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Actividad de seguridad' })).toHaveCount(0);
  });

  test('los datos, el email y la contraseña se cambian desde sus diálogos', async ({ page }) => {
    await preparar(page, { sesiones: [], actividad: [] });
    await page.getByRole('button', { name: 'Gestionar' }).click();
    await expect(page.getByRole('dialog').getByLabel('Nombre')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Subir foto' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cambiar email' }).click();
    await expect(page.getByRole('dialog').getByLabel('Nuevo email')).toBeVisible();
  });

  // Decía «79 €/mes» (el de tarifa) también a quien paga con descuento o por años.
  test('«Tu suscripción» enseña lo que se cobra de verdad; si no se puede leer, el precio del plan', async ({ page }) => {
    let responde = true;
    await montar(page);
    await page.route((u) => u.pathname === '/api/billing/status', (r) => r.fulfill({ json: {
      plan: 'ESTUDIO', subscriptionStatus: 'active', activo: true, configurado: true, esPropietaria: true, bloqueado: false,
      enPrueba: false, pruebaTermina: null, periodoTermina: '2027-12-28T10:00:00+00:00',
    } }));
    await page.route((u) => u.pathname === '/api/billing/mi-suscripcion', (r) => (responde
      ? r.fulfill({ json: { importePeriodoCents: 67150, intervalo: 'anual', acciones: {}, facturas: [] } })
      : r.fulfill({ status: 502, json: { error: 'Stripe no responde' } })));
    await ir(page, 'mi-perfil');
    const bloque = page.getByTestId('bloque-suscripcion');
    await expect(bloque).toContainText('671,50 €/año', { timeout: 30_000 });
    await expect(bloque).not.toContainText('79 €');
    responde = false;
    await page.reload();
    await expect(bloque).toContainText('79 €/mes', { timeout: 30_000 });
  });

  // Todo ficticio: se mira con qué sesión sale cada llamada a Supabase Auth.
  test('cambiar la contraseña no sustituye la sesión, y cerrar las demás nunca cierra esta', async ({ page }) => {
    const llamadas: string[] = [];
    await preparar(page, { sesiones: SESIONES, actividad: [] });
    const usuario = { id: 'auth-e2e-duena', email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    await page.route('**/auth/v1/**', (r) => {
      const url = new URL(r.request().url());
      const ruta = url.pathname.replace('/auth/v1/', '');
      const quien = ruta === 'token' ? '' : ` ${r.request().headers()['authorization']?.replace('Bearer ', '')}`;
      if (ruta === 'logout') llamadas.push(`logout ${url.searchParams.get('scope')}${quien}`);
      if (ruta === 'user' && r.request().method() === 'PUT') llamadas.push(`cambio${quien}`);
      if (ruta === 'logout') return r.fulfill({ status: 204 });
      if (ruta === 'token') {
        llamadas.push('comprobacion');
        return r.fulfill({ json: { access_token: 'sesion-de-comprobar', refresh_token: 'x', expires_in: 3600, expires_at: 4102444800, token_type: 'bearer', user: usuario } });
      }
      return r.fulfill({ json: usuario });
    });

    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByLabel('Contraseña actual').fill('actual-ficticia');
    await dialogo.getByLabel('Nueva contraseña', { exact: true }).fill('nueva-ficticia-1');
    await dialogo.getByLabel('Confirmar nueva contraseña').fill('nueva-ficticia-1');
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click();
    // 't' es la sesión de la pantalla (`montar`): con ella se cambia y ella se conserva.
    await expect.poll(() => llamadas).toEqual(['comprobacion', 'logout local sesion-de-comprobar', 'cambio t', 'logout others t']);

    await page.keyboard.press('Escape');
    llamadas.length = 0;
    await page.getByRole('button', { name: 'Cerrar las demás sesiones' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect.poll(() => llamadas).toEqual(['logout others t']);
    await expect(page.getByRole('heading', { name: 'Cuenta y seguridad' })).toBeVisible();
  });

  test('con una sesión antigua pide el código del correo y cambia con él', async ({ page }) => {
    const cambios: (string | undefined)[] = [];
    let codigosPedidos = 0;
    await preparar(page, { sesiones: [], actividad: [] });
    const usuario = { id: 'auth-e2e-duena', email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    await page.route('**/auth/v1/**', (r) => {
      const ruta = new URL(r.request().url()).pathname.replace('/auth/v1/', '');
      if (ruta === 'logout') return r.fulfill({ status: 204 });
      if (ruta === 'reauthenticate') { codigosPedidos++; return r.fulfill({ json: {} }); }
      if (ruta === 'token') return r.fulfill({ json: { access_token: 'sesion-de-comprobar', refresh_token: 'x', expires_in: 3600, expires_at: 4102444800, token_type: 'bearer', user: usuario } });
      if (ruta === 'user' && r.request().method() === 'PUT') {
        const { nonce } = r.request().postDataJSON() as { nonce?: string };
        cambios.push(nonce);
        if (!nonce) return r.fulfill({ status: 400, json: { code: 400, error_code: 'reauthentication_needed', msg: 'Password update requires reauthentication' } });
      }
      return r.fulfill({ json: usuario });
    });

    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByLabel('Contraseña actual').fill('actual-ficticia');
    await dialogo.getByLabel('Nueva contraseña', { exact: true }).fill('nueva-ficticia-1');
    await dialogo.getByLabel('Confirmar nueva contraseña').fill('nueva-ficticia-1');
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click();
    await dialogo.getByLabel('Código del correo').fill('123456');
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click();

    await expect.poll(() => cambios).toEqual([undefined, '123456']);
    expect(codigosPedidos).toBe(1);
  });
});
