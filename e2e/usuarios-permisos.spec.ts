import { test, expect, type Page, type Route } from '@playwright/test';

// Configuración → Usuarios y permisos: la lista, la ficha, el alta y que quitar el acceso y transferir la
// propiedad manden lo justo. Las reglas de verdad (quién puede) están en supabase/tests/rls-usuarios-permisos.

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';

const persona = (o: Record<string, unknown>) => ({
  email: null, telefono: null, daClases: false, esDuena: false, esYo: false, color: null, avatar: null, fotoUrl: null,
  puedeCambiarAcceso: true, puedeCambiarRol: true, puedeInvitar: false, estado: 'ACTIVO', ...o,
});
const DATOS = {
  yo: { rol: 'PROPIETARIO', esDuena: true },
  ajustes: { recepcionDaCortesias: false, instructorasCreanClases: true },
  estudio: { nombre: 'Studio Carmen', slug: 'studio-carmen' },
  usuarios: [
    persona({ id: 'duena', nombre: 'Carmen', email: 'duena@example.com', rol: 'PROPIETARIO', esDuena: true, esYo: true, puedeCambiarAcceso: false, puedeCambiarRol: false }),
    persona({ id: 'ins-lucia', nombre: 'Lucía Pérez', email: 'lucia@example.com', rol: 'MANAGER' }),
    persona({ id: 'ins-marta', nombre: 'Marta', email: 'marta@example.com', rol: 'RECEPCION', estado: 'PENDIENTE', puedeInvitar: true }),
  ],
};

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function montar(page: Page, ruta: string, datos = DATOS) {
  const llamadas: { ruta: string; cuerpo: string }[] = [];
  await page.addInitScript(([uid]) => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [AUTH_UID] as const);
  // Comodines primero: Playwright resuelve las rutas en orden inverso.
  await page.route('**/api/**', r => json(r, {}));
  await page.route('**/api/layout**', r => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', r => json(r, { bloqueado: false }));
  await page.route('**/api/theme**', r => json(r, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route(u => u.pathname === '/api/estudio/interruptores', r => json(r, { panelNuevo: true, shellNuevo: true }));
  await page.route('**/api/estudio/doble-factor', r => json(r, { exigir: false }));
  await page.route(u => u.pathname === '/api/usuarios', r => json(r, datos));
  await page.route('**/api/usuarios/actividad**', r => json(r, { entradas: [] }));
  for (const p of ['/api/usuarios/acceso', '/api/usuarios/propiedad', '/api/equipo', '/api/equipo/invitar']) {
    await page.route(u => u.pathname === p, r => {
      llamadas.push({ ruta: p, cuerpo: r.request().postData() ?? '' });
      return json(r, { ok: true, email: 'nueva@example.com' });
    });
  }
  await page.route('**/rest/v1/**', r => json(r, []));
  await page.route('**/rest/v1/studios**', r => json(r, { id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen', owner_auth_user_id: AUTH_UID }));
  await page.route('**/rest/v1/rpc/current_studio_id', r => json(r, STUDIO_ID));
  await page.goto(ruta);
  return llamadas;
}

// Los adjuntos de un test que pasa no se conservan: en CI se escriben en la carpeta que el workflow sube siempre.
const CARPETA = process.env.CAPTURAS ?? (process.env.CI ? 'test-results/seo-evidencia/usuarios-permisos' : null);
async function captura(page: Page, nombre: string) {
  if (!CARPETA) return;
  const previo = page.viewportSize();
  for (const [vista, tamano] of [['escritorio', { width: 1280, height: 800 }], ['movil', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(tamano);
    await page.screenshot({ path: `${CARPETA}/${nombre}-${vista}.png`, fullPage: true, animations: 'disabled' });
  }
  if (previo) await page.setViewportSize(previo);
}

test.describe('Usuarios y permisos', () => {
  test('la lista enseña a cada usuario con su estado y su rol', async ({ page }) => {
    await montar(page, '/configuracion/usuarios');
    await expect(page.getByRole('heading', { name: 'Usuarios', level: 1 })).toBeVisible({ timeout: 60_000 });
    const tabla = page.getByRole('table', { name: 'Usuarios' });
    await expect(tabla.getByRole('row')).toHaveCount(4);
    await expect(tabla.getByRole('row', { name: /Marta/ })).toContainText('Sin entrar');
    await expect(tabla.getByRole('row', { name: /Carmen/ })).toContainText('cuenta propietaria');
    await captura(page, 'usuarios-lista');
  });

  test('quitar el acceso pide confirmación y manda solo la ficha y la acción', async ({ page }) => {
    const llamadas = await montar(page, '/configuracion/usuarios/ins-lucia');
    await expect(page.getByRole('heading', { name: 'Lucía Pérez', level: 1 })).toBeVisible({ timeout: 60_000 });
    await captura(page, 'usuarios-ficha');
    await page.getByRole('button', { name: 'Acciones del usuario' }).click();
    await page.getByRole('menuitem', { name: 'Quitar acceso' }).click();
    expect(llamadas).toHaveLength(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await captura(page, 'usuarios-quitar-acceso');
    await page.getByRole('dialog').getByRole('button', { name: 'Quitar acceso' }).click();
    await expect.poll(() => llamadas.length).toBe(1);
    expect(JSON.parse(llamadas[0].cuerpo)).toEqual({ instructorId: 'ins-lucia', accion: 'quitar' });
  });

  test('transferir la propiedad exige escribir el nombre del estudio', async ({ page }) => {
    const llamadas = await montar(page, '/configuracion/usuarios/ins-lucia');
    await page.getByRole('button', { name: 'Acciones del usuario' }).click({ timeout: 60_000 });
    await page.getByRole('menuitem', { name: 'Transferir la propiedad' }).click();
    const dialogo = page.getByRole('dialog');
    const boton = dialogo.getByRole('button', { name: 'Transferir', exact: true });
    await expect(boton).toBeDisabled();
    await captura(page, 'usuarios-transferir');
    await dialogo.getByRole('textbox').fill('Studio Carmen');
    await boton.click();
    await expect.poll(() => llamadas.length).toBe(1);
    expect(JSON.parse(llamadas[0].cuerpo)).toEqual({ instructorId: 'ins-lucia', confirmacion: 'Studio Carmen' });
  });

  test('agregar a alguien crea la ficha sin clases y manda la invitación', async ({ page }) => {
    const llamadas = await montar(page, '/configuracion/usuarios/nuevo');
    await page.getByLabel('Nombre').fill('Ana', { timeout: 60_000 });
    await page.getByLabel('Correo electrónico').fill('ana@example.com');
    await page.getByRole('radio', { name: /Recepción/ }).check();
    await captura(page, 'usuarios-nuevo');
    await page.getByRole('button', { name: 'Agregar' }).click();
    await expect.poll(() => llamadas.length).toBe(2);
    expect(JSON.parse(llamadas[0].cuerpo)).toMatchObject({ nombre: 'Ana', rol: 'RECEPCION', daClases: false });
    expect(llamadas[1].ruta).toBe('/api/equipo/invitar');
  });

  test('agregar con el correo de alguien de baja reactiva su ficha en vez de crear otra', async ({ page }) => {
    const nora = persona({ id: 'ins-nora', nombre: 'Nora', email: 'nora@example.com', rol: 'INSTRUCTOR', estado: 'DE_BAJA', puedeCambiarAcceso: false, conCuenta: false });
    const llamadas = await montar(page, '/configuracion/usuarios/nuevo', { ...DATOS, usuarios: [...DATOS.usuarios, nora] });
    await page.getByLabel('Nombre').fill('Nora', { timeout: 60_000 });
    await page.getByLabel('Correo electrónico').fill('Nora@Example.com');
    await expect(page.getByTestId('ficha-de-baja')).toContainText('está de baja');
    await page.getByRole('radio', { name: /Instructor/ }).check();
    await page.getByRole('button', { name: 'Reactivar su ficha' }).click();
    await expect.poll(() => llamadas.length).toBe(2);
    expect(llamadas[0].ruta).toBe('/api/equipo');
    expect(JSON.parse(llamadas[0].cuerpo)).toEqual({ id: 'ins-nora', changes: { activo: true, rol: 'INSTRUCTOR', nombre: 'Nora', daClases: true } });
    expect(llamadas[1].ruta).toBe('/api/equipo/invitar');
  });

  test('roles y seguridad', async ({ page }) => {
    await montar(page, '/configuracion/usuarios/roles/RECEPCION');
    await page.getByRole('button', { name: 'Expandir todo' }).click({ timeout: 60_000 });
    await expect(page.getByRole('checkbox', { name: /Dar cortesías/ })).toBeVisible();
    await captura(page, 'usuarios-rol');
    await page.goto('/configuracion/usuarios/seguridad');
    await expect(page.getByText('La verificación en dos pasos no es obligatoria')).toBeVisible({ timeout: 60_000 });
    await captura(page, 'usuarios-seguridad');
    await page.goto('/configuracion/usuarios/actividad');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    await captura(page, 'usuarios-actividad');
  });
});
