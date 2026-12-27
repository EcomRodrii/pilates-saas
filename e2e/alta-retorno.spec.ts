import { test, expect, type Page } from '@playwright/test';
import { AUTH_UID, json, montarAlta, STUDIO_ID } from './onboarding-andamio';
import { boton, codigo, conSesion, crearSuEstudio, hastaElCodigo, servidor, titulo } from './alta-andamio';

// ─────────────────────────────────────────────────────────────────────────────
// Volver al alta: por /login, con la sesión abierta, desde un enlace del correo o porque se cerró a mitad.
//
// Lo que impide: una cuenta con el correo confirmado y sin estudio, para siempre (22-sep-2026: 13 de 38), y que otra persona
// del equipo conteste el alta por la propietaria. Todo con CONTADOR (.claude/tentare-os.md).
// ─────────────────────────────────────────────────────────────────────────────

const pendienteBorrado = (cuenta: Record<string, unknown>[]) => cuenta.some((c) => c.pending_studio === null);

test.describe('/login termina un alta a medias', () => {
  // Las cuentas de antes de hoy llevan el nombre en `pending_studio`; las de ahora lo escriben después del código.
  const DE_ANTES = { nombre: 'Mario', pending_studio: { nombre: 'New Opening Marbella', ciudad: 'Marbella', plan: 'BASE' } };

  /** Se cuelga a propósito: sin destino, /login no navega y lo que ha hecho se puede mirar. */
  const sinDestino = (page: Page) => page.route('**/api/auth/destino-post-login**', () => new Promise(() => {}));

  test('con nombre: si crear el estudio falla, NO se borra lo pendiente', async ({ page }) => {
    const red = await servidor(page, { crearFalla: 1 });
    await conSesion(page, DE_ANTES);
    await sinDestino(page);
    await page.goto('/login');
    await expect.poll(() => red.progreso.map((p) => p.evento), { timeout: 20_000 }).toContain('error_estudio');
    await page.waitForTimeout(300);
    expect(red.estudios).toHaveLength(0);
    expect(pendienteBorrado(red.cuenta), 'sin estudio, sigue habiendo qué reintentar').toBe(false);
  });

  test('con nombre: si sale bien, se crea uno y ahí sí se limpia', async ({ page }) => {
    const red = await servidor(page);
    await conSesion(page, DE_ANTES);
    await sinDestino(page);
    await page.goto('/login');
    await expect.poll(() => pendienteBorrado(red.cuenta), { timeout: 20_000 }).toBe(true);
    expect(red.estudios).toHaveLength(1);
    expect(red.estudios[0]).toMatchObject({ nombre: 'New Opening Marbella' });
  });

  test('sin nombre (confirmó el correo y se fue): la lleva a ponérselo, sin crear nada por ella', async ({ page }) => {
    const red = await servidor(page);
    await conSesion(page, { alta_nueva: true, pending_studio: { plan: 'BASE', version: 'v2', condiciones_version: '2026-12-01' } });
    await page.goto('/login', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/crear-estudio\?.*sesion=1/, { timeout: 30_000 });
    await expect(titulo(page, /Tu estudio, con tu nombre/)).toBeVisible({ timeout: 30_000 });
    expect(red.estudios).toHaveLength(0);
    expect(pendienteBorrado(red.cuenta)).toBe(false);
    await crearSuEstudio(page);
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 20_000 });
    expect(red.estudios).toHaveLength(1);
    expect(pendienteBorrado(red.cuenta)).toBe(true);
  });
});

test.describe('con la sesión ya abierta', () => {
  test('sin estudio: no se le pide otra cuenta ni código, ve con qué correo está y lo crea', async ({ page }) => {
    const red = await servidor(page);
    await conSesion(page, { full_name: 'Ana Vega' });
    await page.goto('/crear-estudio');
    await expect(page.getByText(/Has entrado como ana@example\.com/)).toBeVisible({ timeout: 30_000 });
    // Su nombre viene de Google: se le da puesto.
    await expect(page.getByLabel('Tu nombre')).toHaveValue('Ana Vega');
    // Aquí no pasó por el registro: las condiciones se aceptan en este botón.
    await expect(page.getByRole('link', { name: 'Condiciones' })).toBeVisible();
    expect(red.preguntas).toBeGreaterThan(0);
    await crearSuEstudio(page);
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 20_000 });
    expect(red.altas).toHaveLength(0);
    expect(red.estudios).toHaveLength(1);
  });

  test('con estudio: al panel, sin crear otro', async ({ page }) => {
    const red = await servidor(page);
    await conSesion(page);
    await page.route('**/api/auth/destino-post-login**', (r) => json(r, { tipo: 'entra', destino: '/dashboard' }));
    await page.goto('/crear-estudio');
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    expect(red.estudios).toHaveLength(0);
  });

  test('«No soy yo» cierra la sesión y vuelve al principio', async ({ page }) => {
    await servidor(page);
    await page.route('**/auth/v1/logout**', (r) => r.fulfill({ status: 204 }));
    await conSesion(page);
    await page.goto('/crear-estudio');
    await boton(page, 'No soy yo').click({ timeout: 30_000 });
    await expect(titulo(page, 'Crea tu estudio gratis')).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => localStorage.getItem('sb-example-auth-token'))).toBeNull();
  });

  test('sin sesión ni se pregunta: el registro sale tal cual', async ({ page }) => {
    const red = await servidor(page);
    await page.goto('/crear-estudio?sesion=1');
    await expect(titulo(page, 'Crea tu estudio gratis')).toBeVisible({ timeout: 30_000 });
    await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
    expect(red.preguntas).toBe(0);
  });

  test('el servidor sabe en qué paso está, y si ese aviso falla el alta sigue igual', async ({ page }) => {
    const red = await servidor(page, { crearFalla: 1, progresoCaido: true });
    await conSesion(page);
    await page.goto('/crear-estudio');
    await expect.poll(() => red.progreso.map((p) => p.evento), { timeout: 30_000 }).toContain('inicio');
    await crearSuEstudio(page);
    await expect.poll(() => red.progreso.map((p) => p.evento), { timeout: 20_000 }).toContain('error_estudio');
    // Lo aceptado queda apuntado antes de crear el estudio.
    const plan = red.progreso.find((p) => p.evento === 'plan');
    expect(plan).toMatchObject({ estudio: 'Estudio Aurora' });
    expect(plan?.condiciones).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await boton(page, 'Crear mi estudio').click();
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 20_000 });
    expect(red.estudios).toHaveLength(1);
  });
});

test('si el estudio se creó en otro sitio con esta pantalla abierta, entra en él y no crea un segundo', async ({ page }) => {
  const red = await servidor(page);
  await hastaElCodigo(page);
  await codigo(page);
  await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
  await page.route('**/api/auth/destino-post-login**', (r) => json(r, { tipo: 'entra', destino: '/dashboard' }));
  await page.getByPlaceholder('Nombre del estudio').fill('Luna Pilates');
  await page.getByPlaceholder('Tu nombre').fill('Ana Vidal');
  await boton(page, 'Crear mi estudio').click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  expect(red.estudios).toHaveLength(0);
  expect(red.cuenta.at(-1), 'y otro acceso no vuelve a montarla ni la lleva a pagar').toMatchObject({ pending_studio: null, plan_elegido: null });
});

test('con la sesión cerrada, lo dice con un enlace para volver a entrar', async ({ page }) => {
  const red = await servidor(page);
  await hastaElCodigo(page);
  await codigo(page);
  await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
  await page.getByPlaceholder('Nombre del estudio').fill('Luna Pilates');
  await page.getByPlaceholder('Tu nombre').fill('Ana Vidal');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('sb-')) localStorage.removeItem(k); });
  await boton(page, 'Crear mi estudio').click();
  await expect(page.getByRole('link', { name: 'Vuelve a entrar' })).toHaveAttribute('href', /^\/login/);
  expect(red.estudios).toHaveLength(0);
});

test('recargar después del código vuelve a «Tu estudio», sin otra cuenta ni otro código', async ({ page }) => {
  const red = await servidor(page);
  await hastaElCodigo(page);
  await codigo(page);
  await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
  await page.getByPlaceholder('Nombre del estudio').fill('Estudio Aurora');
  await page.reload();
  await expect(page.getByPlaceholder('Nombre del estudio')).toHaveValue('Estudio Aurora', { timeout: 30_000 });
  expect(red.altas).toHaveLength(1);
  expect(red.codigos).toHaveLength(1);
});

/** Creó su estudio y cerró en su plan o en «¿Cómo podemos ayudarte?». */
async function dejadoAMedias(page: Page, ruta = '/dashboard', rol: 'PROPIETARIO' | 'RECEPCION' | 'INSTRUCTOR' = 'PROPIETARIO', sinPlan = false) {
  const e = { sello: null as string | null };
  await montarAlta(page, {
    ruta,
    antes: async (p) => {
      await p.route('**/api/alta/estado**', (r) => (sinPlan ? json(r, { error: 'No se ha podido comprobar' }, 500) : json(r, { claseReservable: false, foundingGratis: true })));
      await p.route('**/rest/v1/studios**', (r) => {
        if (r.request().method() === 'PATCH') {
          const c = r.request().postDataJSON() as Record<string, unknown>;
          if (typeof c.bienvenida_vista_en === 'string') e.sello = c.bienvenida_vista_en;
          return json(r, [{ id: STUDIO_ID }]);
        }
        return json(r, { id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen', color_primario: '#343825', owner_auth_user_id: rol === 'PROPIETARIO' ? AUTH_UID : 'auth-otra-persona', plan: 'BASE', bienvenida_vista_en: e.sello, creado_en: new Date().toISOString() });
      });
      if (rol !== 'PROPIETARIO') {
        await p.route('**/rest/v1/instructores**', (r) => json(r, [{ id: 'ins-1', studio_id: STUDIO_ID, nombre: 'Ana Peña', activo: true, rol, color: '#8B7355', auth_user_id: AUTH_UID }]));
      }
    },
  });
  return e;
}

test.describe('quien cerró antes de terminar', () => {
  test.describe.configure({ timeout: 120_000 });

  test('lo encuentra en el panel, puede omitirlo y no le vuelve a salir', async ({ page }) => {
    const e = await dejadoAMedias(page);
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 45_000 });
    await boton(page, 'Omitir').click();
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
    expect(e.sello).toBeNull();
    await boton(page, 'Omitir').click();
    await expect.poll(() => e.sello).not.toBeNull();
    await expect(page.locator('.bz')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('html[data-entrada]')).toHaveCount(0, { timeout: 30_000 });
    await page.reload();
    await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(1_000);
    await expect(page.locator('.bz')).toHaveCount(0);
  });

  test('si no se puede saber su plan, no se le enseña ninguno: pasa a lo siguiente', async ({ page }) => {
    await dejadoAMedias(page, '/dashboard', 'PROPIETARIO', true);
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText('Founding Studio')).toHaveCount(0);
    await expect(page.locator('.bz').getByRole('button', { name: 'Volver' })).toHaveCount(0);
  });

  // Se prueba aquí y no en el registro porque el CI no tiene FOUNDING_GRATIS: la pantalla y lo que elige son los mismos.
  // Se prueba aquí y no en el registro porque el CI no tiene FOUNDING_GRATIS: la pantalla y lo que decide son los mismos.
  const eligioEstudio = (page: Page) => page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-eligio')) return;
    sessionStorage.setItem('e2e-eligio', '1');
    localStorage.setItem('tentare:alta-intencion-plan', JSON.stringify({ plan: 'ESTUDIO', intervalo: 'mensual', guardado: Date.now() }));
  });

  test('si eligió Estudio en la web y lo dejó a medias, sigue siendo ese: al terminar va a confirmarlo', async ({ page }) => {
    await eligioEstudio(page);
    await dejadoAMedias(page);
    await expect(titulo(page, /un respiro/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/Todavía no se te cobra nada/)).toBeVisible();
    await boton(page, 'Vamos allá').click();
    await boton(page, 'Continuar').click();
    await expect(page).toHaveURL(/\/suscripcion\?elegir=ESTUDIO&intervalo=mensual/, { timeout: 60_000 });
    expect(await page.evaluate(() => localStorage.getItem('tentare:alta-intencion-plan')), 'otro día no le vuelve a llevar').toBeNull();
  });

  test('«Omitir» en el plan que eligió en la web no le lleva a pagar', async ({ page }) => {
    await eligioEstudio(page);
    await dejadoAMedias(page);
    await expect(titulo(page, /un respiro/)).toBeVisible({ timeout: 45_000 });
    await boton(page, 'Omitir').click();
    await boton(page, 'Continuar').click();
    await expect(page.locator('.bz')).toHaveCount(0, { timeout: 30_000 });
    expect(page.url()).not.toContain('/suscripcion');
  });

  test('el botón del correo (/calendario?primera=1) le lleva primero a lo que le quedaba, sin darlo por hecho', async ({ page }) => {
    const e = await dejadoAMedias(page, '/calendario?primera=1');
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('primera-clase-en-calendario')).toHaveCount(0);
    expect(e.sello).toBeNull();
  });

  // Si la contestara otra persona del equipo, la propietaria no la vería nunca: el sello es del estudio, no de quien mira.
  for (const rol of ['RECEPCION', 'INSTRUCTOR'] as const) {
    test(`a ${rol} no le sale ni la da por hecha`, async ({ page }) => {
      const e = await dejadoAMedias(page, '/calendario', rol);
      // El instructor no entra al panel: la puerta le manda a Tentare Manager.
      await expect(rol === 'INSTRUCTOR' ? page.getByRole('link', { name: 'Abrir Tentare Manager' }) : page.getByRole('navigation').first()).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(1_000);
      await expect(page.locator('.bz')).toHaveCount(0);
      expect(e.sello).toBeNull();
    });
  }
});
