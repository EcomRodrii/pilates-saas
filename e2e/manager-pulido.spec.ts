import { test, expect, type Page, type Route } from '@playwright/test';
import { capacidades, clase, json, montar, STUDIO, UID } from './manager-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager: cómo se siente al usarlo con el dedo.
//
//   1. Tocar un botón no lo rodea de azul, tampoco al cerrar la hoja que abrió. Con teclado, el aro está.
//   2. Cada pantalla llena el alto y es opaca: al entrar tapa a la de antes, sin que asome.
//   3. Se entra en una ficha con el nombre ya puesto, no con «Cliente» mientras carga.
//   4. Quien ya entró en este dispositivo ve su pantalla sin esperar al servidor. Y el servidor sigue mandando: sin
//      sesión, sin el segundo paso, sin acceso o con otro papel, se atiende en cuanto contesta.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const barra = (page: Page) => page.getByRole('navigation', { name: 'Secciones' });
const aroDelFoco = (page: Page) => page.evaluate(() => {
  const e = document.activeElement;
  return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'sin foco';
});

const opcionesDeClase = (page: Page) => page.route((u) => u.pathname === '/api/gestion/clase', (r) => json(r, {
  tipos: [{ id: 't1', nombre: 'Reformer', duracionMin: 50 }], salas: [{ id: 'sa1', nombre: 'Sala 1' }], instructoras: [{ id: 'i1', nombre: 'Ana Ferrer' }],
}));

/** `/api/gestion/sesion` se queda esperando hasta que el test conteste. */
async function sesionEnEspera(page: Page) {
  type Respuesta = (r: Route) => Promise<unknown>;
  const llego = Promise.withResolvers<void>();
  const turno = Promise.withResolvers<Respuesta>();
  await page.route((u) => u.pathname === '/api/gestion/sesion', async (r) => { llego.resolve(); await (await turno.promise)(r); });
  return { llego: llego.promise, contestar: turno.resolve };
}

test('con el dedo, nada se rodea de azul; con el teclado, el foco se ve', async ({ page, browserName }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await opcionesDeClase(page);
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await expect(hoja).toBeVisible();
  expect(await aroDelFoco(page), 'al abrir la hoja').not.toBe('solid');
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(hoja).toBeHidden();
  expect(await aroDelFoco(page), 'al cerrarla, el foco vuelve al botón').not.toBe('solid');

  // En WebKit el tabulador solo pasa por los campos de texto, y aquí no hay ninguno.
  if (browserName === 'webkit') return;
  await page.keyboard.press('Tab');
  expect(await aroDelFoco(page), 'con Tab').toBe('solid');
});

test('cada pantalla llena el alto y es opaca', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  for (const ruta of ['hoy', 'agenda', 'clientes', 'buscar', 'mas', 'membresias', 'equipo', 'equipo/m1', 'informes', 'ajustes', 'clase/c-futura']) {
    await page.goto(`/manager/${ruta}`);
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    const { alto, fondo } = await page.locator('main.gm-pantalla').evaluate((e) => ({ alto: e.getBoundingClientRect().height, fondo: getComputedStyle(e).backgroundColor }));
    expect(alto, ruta).toBeGreaterThanOrEqual(844);
    expect(fondo, `${ruta}: sin transparencia`).toMatch(/^rgb\(/);
  }
});

test('la ficha entra con el nombre que ya decía la fila', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  const suelta = Promise.withResolvers<void>();
  await page.route((u) => u.pathname === '/api/gestion/clientes', async (r) => {
    const { id } = r.request().postDataJSON() as { id?: string };
    if (!id) return json(r, { clientes: [{ id: 's1', nombre: 'Laura Mena' }] });
    await suelta.promise;
    return json(r, { ficha: { id, nombre: 'Laura Mena', email: null, telefono: '600000000', proximas: [] } });
  });
  await page.goto('/manager/clientes');
  await page.getByRole('link', { name: 'Laura Mena' }).tap({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/clientes\/s1$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { level: 1 }), 'aún no ha llegado la ficha').toHaveText('Laura Mena');
  await expect(page.getByRole('link', { name: /Llamar/ })).toHaveCount(0);
  suelta.resolve();
  await expect(page.getByRole('link', { name: /Llamar/ })).toBeVisible();
});

test.describe('al volver a abrirla', () => {
  /** Se entra una vez y se vuelve a abrir con el servidor todavía sin contestar. */
  async function reabrir(page: Page, ruta: string) {
    const montado = await montar(page, { rol: 'PROPIETARIO' });
    await page.goto(`/manager/${ruta}`);
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    const sesion = await sesionEnEspera(page);
    await page.reload();
    await sesion.llego;
    await expect(barra(page), 'se ve sin esperar').toBeVisible();
    return { ...montado, ...sesion };
  }
  const guardado = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentare-manager:v1:')));

  test('es la misma sesión: sigue donde estaba y no se pide todo dos veces', async ({ page }) => {
    const { contestar, registro } = await reabrir(page, 'hoy');
    await expect(page.getByTestId('resumen-dia')).toContainText('12 de 24');
    const antes = registro.llamadas.filter((l) => l === 'agenda:gestion').length;
    contestar((r) => r.fallback());
    await expect.poll(() => registro.llamadas.filter((l) => l === 'sesion').length).toBe(2);
    await expect(page.getByTestId('resumen-dia')).toContainText('12 de 24');
    expect(registro.llamadas.filter((l) => l === 'agenda:gestion').length).toBe(antes);
  });

  test('ahora es recepción: pierde lo que ya no es suyo', async ({ page }) => {
    const { contestar } = await reabrir(page, 'informes');
    contestar((r) => json(r, {
      rol: 'RECEPCION', studioId: STUDIO, slug: 'pilates-centro', estudio: 'Pilates Centro', nombre: 'Cloe Martín',
      capacidades: capacidades('RECEPCION'), qrAcceso: false, creaClases: true, alta: null,
    }));
    await expect(page).toHaveURL(/\/manager\/hoy$/);
    await expect(barra(page).getByRole('link', { name: 'Llegadas' })).toBeVisible();
  });

  test('le falta el segundo paso: a verificarlo, aunque una pantalla diga antes que no hay sesión', async ({ page }) => {
    await page.route((u) => u.pathname === '/api/gestion/agenda', (r) => json(r, { error: 'No autorizado' }, 401));
    const { contestar } = await reabrir(page, 'agenda');
    contestar((r) => json(r, { error: 'doble_factor_requerido' }, 403));
    await expect(page).toHaveURL(/\/verificar-acceso\?volver=/);
  });

  test('ya no está en el equipo: se dice, y de ese estudio no queda nada guardado', async ({ page }) => {
    const { contestar } = await reabrir(page, 'hoy');
    expect((await guardado(page)).length).toBeGreaterThan(0);
    await page.route('**/auth/v1/user**', (r) => json(r, { id: UID, aud: 'authenticated', role: 'authenticated', email: 'equipo@example.com' }));
    contestar((r) => json(r, { error: 'No autorizado' }, 401));
    await expect(barra(page)).toHaveCount(0);
    expect(await guardado(page)).toEqual([]);
  });

  test('lo que se guarda mientras tanto no lo pisa una respuesta de antes', async ({ page }) => {
    const { contestar } = await reabrir(page, 'ajustes');
    const qr = page.getByRole('switch', { name: 'Control de acceso con QR' });
    await expect(qr).not.toBeChecked();
    await qr.tap();
    await expect(qr).toBeChecked();
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toBeVisible();
    contestar((r) => r.fallback());
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain('"qrAcceso":true');
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toBeVisible();
  });

  test('cierran el estudio por no pagar: no queda nada guardado, conteste quien conteste antes', async ({ page }) => {
    let bloqueado = false;
    // Con otro estudio no se le manda fuera: se queda en esta página, que es donde la sesión llega después.
    await montar(page, { rol: 'PROPIETARIO', sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'PROPIETARIO' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'PROPIETARIO' }] });
    await page.route((u) => u.pathname === '/api/billing/status', (r) => (bloqueado
      ? json(r, { bloqueado: true, esPropietaria: true, estudioId: STUDIO, plan: 'BASE', activo: false, configurado: true, subscriptionStatus: null }) : r.fallback()));
    await page.goto('/manager/hoy');
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    bloqueado = true;
    const { contestar } = await sesionEnEspera(page);
    await page.reload();
    const cerrado = page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' });
    await expect(cerrado, 'se cierra antes de que conteste la sesión').toBeVisible();
    const contestada = page.waitForResponse((r) => r.url().includes('/api/gestion/sesion'));
    contestar((r) => r.fallback());
    await contestada;
    await page.waitForTimeout(500);
    expect(await guardado(page)).toEqual([]);
    await expect(cerrado).toBeVisible();
  });

  test('la sesión se cerró en otro sitio: al login', async ({ page }) => {
    const { contestar } = await reabrir(page, 'hoy');
    contestar((r) => json(r, { error: 'No autorizado' }, 401));
    await expect(page).toHaveURL(/\/login\?destino=/);
  });
});
