import { test, expect, type Page, type Route } from '@playwright/test';

// Apagar «Permitir clase fija» puede soltar reservas ya hechas: se cuenta y se confirma antes de guardar.
// Mismo montaje que paquetes-formulario.spec.ts.

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';

const STUDIO_ROW = {
  id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen',
  owner_auth_user_id: AUTH_UID, email: 'carmen@example.com', moneda: 'EUR',
};

const TIPOS_CLASE = [
  { id: 'tc-reformer', studio_id: STUDIO_ID, nombre: 'Reformer', duracion_min: 50, color: '#6D28D9' },
  { id: 'tc-mat', studio_id: STUDIO_ID, nombre: 'Mat', duracion_min: 50, color: '#F7A6C4' },
];

async function seedSesionDeDuena(page: Page) {
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: uid, email: 'carmen@example.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function mockBackend(page: Page, planesIniciales: Record<string, unknown>[] = []) {
  const planes: Record<string, unknown>[] = [...planesIniciales];
  const vinculos: Record<string, unknown>[] = [];

  // OJO: Playwright resuelve las rutas en orden INVERSO al de registro, así que
  // los comodines van PRIMERO y las específicas después.
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/api/layout**', route =>
    json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route =>
    json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/rest/v1/studios**', route => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/tipos_clase**', route => json(route, TIPOS_CLASE));

  await page.route('**/rest/v1/planes_tarifa**', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      const payload = JSON.parse(req.postData() || '{}');
      planes.push(...(Array.isArray(payload) ? payload : [payload]));
      return json(route, [], 201);
    }
    if (req.method() === 'PATCH') {
      const cambios = JSON.parse(req.postData() || '{}');
      const id = decodeURIComponent(req.url().match(/id=eq\.([^&]+)/)?.[1] ?? '');
      const i = planes.findIndex(p => p.id === id);
      if (i >= 0) planes[i] = { ...planes[i], ...cambios };
      // Devuelve las filas TOCADAS, como hace PostgREST con `.select()`. Devolver
      // `[]` era irrealista y, desde que la escritura distingue «0 filas» de
      // «escrito» —para no cantar «Tarifa actualizada» cuando la RLS rechaza—,
      // este mock hacía fallar el guardado en el test y solo en el test.
      return json(route, i >= 0 ? [{ id }] : [], 200);
    }
    return json(route, planes);
  });
  await page.route('**/rest/v1/plan_tipos_clase**', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      const payload = JSON.parse(req.postData() || '{}');
      vinculos.push(...(Array.isArray(payload) ? payload : [payload]));
      return json(route, [], 201);
    }
    if (req.method() === 'DELETE') {
      // Las filas borradas, como PostgREST con `select` (el guardado cuenta filas).
      const planId = decodeURIComponent(req.url().match(/plan_id=eq\.([^&]+)/)?.[1] ?? '');
      const quitados = vinculos.filter(v => v.plan_id === planId).length;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Array.from({ length: quitados }, () => ({ plan_id: planId }))) });
    }
    return json(route, vinculos);
  });

  return { planes, vinculos };
}

/** Las acciones de una fila van en su ⋮. */
async function editarLaPrimera(page: Page) {
  await page.getByTestId('fila-plan').first().getByRole('button', { name: /^Acciones de/ }).click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
}

const MIXTA = {
  id: 'plan-mixta', studio_id: STUDIO_ID, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, activo: true,
  reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: ['tc-reformer'] }], plaza_fija_con_reparto: true,
};

async function montar(page: Page, comprobar: 'bien' | 'falla') {
  const { planes } = await mockBackend(page, [{ ...MIXTA }]);
  const peticiones: (string | null)[] = [];
  // El cerrojo de la base rechaza la escritura directa; el guardado pasa por `guardar_tarifa`.
  await page.route('**/rest/v1/planes_tarifa**', route => route.request().method() === 'PATCH'
    ? json(route, { message: 'CONFIRMAR_FIJAS' }, 400) : route.fallback());
  await page.route('**/rest/v1/rpc/guardar_tarifa', route => {
    const { p_huella } = route.request().postDataJSON() as { p_huella: string | null };
    peticiones.push(p_huella);
    if (comprobar === 'falla') return json(route, { message: 'x' }, 500);
    if (p_huella !== 'h1') return json(route, { guardado: false, reservas: 25, clientas: 5, politica: 'LIBERAR', huella: 'h1' });
    planes[0] = { ...planes[0], plaza_fija_con_reparto: false };
    return json(route, { guardado: true });
  });
  await seedSesionDeDuena(page);
  await page.goto('/productos');
  await expect(page.getByTestId('fila-plan').first()).toBeVisible({ timeout: 30_000 });
  await editarLaPrimera(page);
  const d = page.getByRole('dialog', { name: 'Editar tarifa' });
  await d.getByText('Permitir clase fija', { exact: true }).click();
  await d.getByRole('button', { name: 'Guardar cambios' }).first().click();
  return { planes, peticiones, d };
}

const aviso = (page: Page) => page.getByRole('dialog', { name: 'Este cambio afecta a reservas' });

test('cancelar no cambia nada', async ({ page }) => {
  const { planes, peticiones } = await montar(page, 'bien');
  await expect(aviso(page)).toContainText('25 reservas de 5 clientas');
  await expect(aviso(page)).toContainText('Se cancelarán sin aviso previo');
  await aviso(page).getByRole('button', { name: 'Cancelar' }).click();
  await expect(aviso(page)).toBeHidden();
  expect(peticiones).toEqual([null]);
  expect(planes[0].plaza_fija_con_reparto).toBe(true);
});

test('confirmar guarda con lo que se vio', async ({ page }) => {
  const { planes, peticiones } = await montar(page, 'bien');
  await aviso(page).getByRole('button', { name: 'Guardar igualmente' }).click();
  await expect.poll(() => planes[0].plaza_fija_con_reparto).toBe(false);
  expect(peticiones).toEqual([null, 'h1']);
});

test('si no se puede comprobar, no se guarda', async ({ page }) => {
  const { planes, d } = await montar(page, 'falla');
  await expect(d).toContainText('no se ha guardado nada');
  await expect(aviso(page)).toBeHidden();
  expect(planes[0].plaza_fija_con_reparto).toBe(true);
});
