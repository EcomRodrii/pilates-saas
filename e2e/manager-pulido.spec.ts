import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { capacidades, clase, json, montar, STORAGE_KEY, STUDIO, UID } from './manager-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager: cómo se siente al usarlo con el dedo.
//
//   1. Tocar un botón no lo rodea de azul, tampoco al cerrar la hoja que abrió. Con teclado, el aro está.
//   2. Cada pantalla llena el alto y es opaca: al entrar tapa a la de antes, sin que asome.
//   3. Se entra en una ficha con el nombre ya puesto, no con «Cliente» mientras carga.
//   4. Quien ya entró en este dispositivo ve su pantalla sin esperar al servidor. Y el servidor sigue mandando: sin
//      sesión, sin el segundo paso, sin acceso, en otra sede o con otro papel, se atiende en cuanto contesta, y lo que se
//      guarde antes espera a esa respuesta.
//   5. Una hoja que empieza por un campo lo enfoca ya en su sitio: el iPhone corre la pantalla hasta donde esté el campo
//      en ese momento, y con la hoja aún subiendo se quedaba en blanco sobre el teclado. Y lo que no cabe se desliza.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

/** En un teléfono las direcciones son las del panel; con el navegador del ordenador, las de Manager. */
const HOY = /\/(manager\/hoy|dashboard)$/;
const barra = (page: Page) => page.getByRole('navigation', { name: 'Secciones' });
const aroDelFoco = (page: Page) => page.evaluate(() => {
  const e = document.activeElement;
  return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'sin foco';
});

/** Lo que contesta el servidor a quien ya está dentro. */
const suSesion = (rol: 'PROPIETARIO' | 'RECEPCION', extra: Record<string, unknown> = {}) => ({
  rol, studioId: STUDIO, slug: 'pilates-centro', estudio: 'Pilates Centro', nombre: 'Cloe Martín', capacidades: capacidades(rol),
  qrAcceso: false, creaClases: true, alta: null, ...extra,
});
const EN_NORTE = { studioId: 'studio-norte', slug: 'pilates-norte', estudio: 'Pilates Norte' };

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
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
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
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  // Sin esto «Clientes» se mediría con su aviso de error.
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { clientes: [{ id: 's1', nombre: 'Laura Mena' }] }));
  for (const ruta of ['hoy', 'agenda', 'clientes', 'buscar', 'mas', 'membresias', 'equipo', 'equipo/m1', 'informes', 'ajustes', 'clase/c-futura']) {
    await page.goto(`/manager/${ruta}`);
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    // Se mide la pantalla cargada, no su esqueleto, que también llena el alto. `:visible`: los de las hojas cerradas no cuentan.
    const pantalla = page.locator('main.gm-pantalla');
    await expect(pantalla).toBeVisible({ timeout: 60_000 });
    await expect(pantalla.locator('.gm-esqueleto:visible, .gm-cargando:visible'), `${ruta}: sigue cargando`).toHaveCount(0, { timeout: 60_000 });
    if (ruta === 'clientes') await expect(page.getByRole('link', { name: 'Laura Mena' })).toBeVisible({ timeout: 60_000 });
    if (ruta === 'clase/c-futura') await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 60_000 });
    // Se reintenta: medir un `<main>` que la carga acaba de quitar da 0.
    await expect.poll(() => pantalla.evaluate((e) => Math.round(e.getBoundingClientRect().height)), { message: ruta }).toBeGreaterThanOrEqual(844);
    await expect(pantalla, `${ruta}: sin transparencia`).toHaveCSS('background-color', /^rgb\(/);
  }
});

/** «Nuevo cliente» necesita saber qué pide el estudio: sin eso avisa arriba, y el aviso mueve los campos. */
const sembrarAlta = (page: Page) =>
  page.route((u) => u.pathname === '/api/gestion/cliente', (r) => json(r, { pideApellidos: false, pideMayoriaDeEdad: false }));
const queLlegue = (hoja: Locator) => hoja.evaluate((d) => Promise.all(d.getAnimations().map((x) => x.finished)));

test('«Nuevo cliente»: el campo ya está en su sitio al recibir el foco, y lo escrito no se pierde', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await sembrarAlta(page);
  await page.addInitScript(() => {
    const w = window as unknown as { focos: Array<{ arriba: number; abajo: number; nombre: string | null }> };
    w.focos = [];
    document.addEventListener('focusin', (e) => {
      if (!(e.target instanceof HTMLInputElement) || !e.target.closest('dialog')) return;
      const c = e.target.getBoundingClientRect();
      w.focos.push({ arriba: c.top, abajo: c.bottom, nombre: e.target.closest('label')?.textContent ?? null });
    });
  });
  await page.goto('/manager/clientes');
  const abrir = page.getByRole('button', { name: 'Nuevo cliente' });
  const hoja = page.getByRole('dialog', { name: 'Nuevo cliente' });
  await abrir.tap({ timeout: 60_000 });
  const nombre = hoja.getByRole('textbox', { name: 'Nombre' });
  await expect(nombre).toBeFocused();
  const focos = await page.evaluate(() => (window as unknown as { focos: Array<{ arriba: number; abajo: number; nombre: string | null }> }).focos);
  expect(focos).toHaveLength(1);
  expect(focos[0].nombre).toBe('Nombre');
  // El teclado de un iPhone ocupa unos 380 px de los 844.
  expect(focos[0].arriba).toBeGreaterThan(0);
  expect(focos[0].abajo).toBeLessThan(844 - 380);

  // Sube igual que las demás, y acaba donde estaba al enfocarla.
  expect(await hoja.evaluate((d) => getComputedStyle(d).animationName)).toBe('gm-hoja-entra');
  await queLlegue(hoja);
  expect(Math.abs((await nombre.boundingBox())!.y - focos[0].arriba)).toBeLessThan(2);

  await nombre.fill('María');
  await nombre.blur(); // el teclado se cierra
  await hoja.getByRole('textbox', { name: 'Teléfono' }).tap();
  await expect(nombre).toHaveValue('María');
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(hoja).toBeHidden();
  await abrir.tap();
  await expect(nombre).toBeFocused();
});

test('una hoja que no cabe se desliza: no se come filas, y con el teclado abierto se llega a la última', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await sembrarAlta(page);
  await page.setViewportSize({ width: 390, height: 300 });
  await page.goto('/manager/clientes');
  await page.getByRole('button', { name: 'Nuevo cliente' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nuevo cliente' });
  await expect(hoja.getByRole('textbox', { name: 'Nombre' })).toBeFocused();
  await queLlegue(hoja);
  const formulario = hoja.locator('form');
  expect(await formulario.evaluate((f) => f.scrollHeight - f.clientHeight)).toBeGreaterThan(0);
  const comido = await formulario.locator('.gm-grupo').evaluateAll((gs) => gs.map((g) => g.scrollHeight - g.clientHeight));
  expect(comido).toEqual([0, 0]);

  // Aquí en Safari ya cabe entera, y el teclado tapa el final: no contaba el hueco si sin él no sobraba nada.
  await page.setViewportSize({ width: 390, height: 340 });
  // Playwright no saca teclado: se le dice a la página que tapa 160 px, como lo dice el navegador.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => 340 - 160 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await formulario.evaluate((f) => f.scrollTo(0, f.scrollHeight));
  const ultima = (await hoja.getByRole('textbox', { name: 'Teléfono' }).boundingBox())!;
  expect(ultima.y).toBeGreaterThan((await formulario.boundingBox())!.y);
  expect(ultima.y + ultima.height).toBeLessThan(340 - 160);
});

test('la ficha entra con el nombre que ya decía la fila', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  const suelta = Promise.withResolvers<void>();
  await page.route((u) => u.pathname === '/api/gestion/clientes', async (r) => {
    const { id } = r.request().postDataJSON() as { id?: string };
    if (!id) return json(r, { clientes: [{ id: 's1', nombre: 'Laura Mena' }] });
    await suelta.promise;
    return json(r, { ficha: { id, nombre: 'Laura Mena', email: null, telefono: '600000000', proximas: [] } });
  });
  await page.goto('/manager/clientes');
  await page.getByRole('link', { name: 'Laura Mena' }).tap({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/(manager\/clientes|clientas)\/s1$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { level: 1 }), 'aún no ha llegado la ficha').toHaveText('Laura Mena');
  await expect(page.getByRole('link', { name: /Llamar/ })).toHaveCount(0);
  suelta.resolve();
  await expect(page.getByRole('link', { name: /Llamar/ })).toBeVisible();
});

test.describe('al volver a abrirla', () => {
  /** Se entra una vez y se vuelve a abrir con el servidor todavía sin contestar. */
  async function reabrir(page: Page, ruta: string, sembrar?: () => Promise<void>) {
    const montado = await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
    await sembrar?.();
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
    await page.waitForTimeout(500); // lo que tardaría en volver a pedirlo
    await expect(page.getByTestId('resumen-dia')).toContainText('12 de 24');
    expect(registro.llamadas.filter((l) => l === 'agenda:gestion').length).toBe(antes);
  });

  test('ahora es recepción: pierde lo que ya no es suyo', async ({ page }) => {
    const { contestar } = await reabrir(page, 'informes');
    contestar((r) => json(r, suSesion('RECEPCION')));
    await expect(page).toHaveURL(HOY);
    await expect(barra(page).getByRole('link', { name: 'Llegadas' })).toBeVisible();
  });

  test('le falta el segundo paso: a verificarlo, aunque una pantalla diga antes que no hay sesión', async ({ page }) => {
    await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
    await page.goto('/manager/agenda');
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    const falta = (r: Route) => json(r, { error: 'doble_factor_requerido' }, 403);
    await page.route((u) => u.pathname === '/api/gestion/agenda', (r) => json(r, { error: 'No autorizado' }, 401));
    // La primera es la del arranque y espera; las demás las hace la pantalla para saber si su 401 va en serio.
    const arranque = Promise.withResolvers<void>();
    const pregunto = Promise.withResolvers<void>();
    let veces = 0;
    await page.route((u) => u.pathname === '/api/gestion/sesion', async (r) => {
      if (++veces === 1) await arranque.promise;
      await falta(r);
      if (veces > 1) pregunto.resolve();
    });
    await page.reload();
    await pregunto.promise;
    await page.waitForTimeout(500);
    await expect(page, 'aún no se sabe: no se cierra la sesión').toHaveURL(/\/(manager\/agenda|calendario)$/);
    arranque.resolve();
    await expect(page).toHaveURL(/\/verificar-acceso\?volver=/);
  });

  test('en el ordenador se ha cambiado de sede: lo que se guarda antes de saberlo no va a la otra', async ({ page }) => {
    const altas: unknown[] = [];
    const { contestar, registro } = await reabrir(page, 'clientes', async () => {
      await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { clientes: [] }));
      await page.route((u) => u.pathname === '/api/gestion/cliente', (r) => {
        const b = r.request().postDataJSON() as { accion: string };
        if (b.accion !== 'opciones') altas.push(b);
        return json(r, b.accion === 'opciones' ? { pideApellidos: false, pideMayoriaDeEdad: false } : { ok: true });
      });
    });
    await page.getByRole('button', { name: 'Nuevo cliente' }).tap();
    const hoja = page.getByRole('dialog', { name: 'Nuevo cliente' });
    await hoja.getByLabel('Nombre', { exact: true }).fill('Clara');
    await hoja.getByRole('button', { name: 'Crear cliente' }).tap();
    await page.waitForTimeout(500);
    expect(altas, 'espera a saber en qué sede está').toEqual([]);
    contestar((r) => json(r, suSesion('PROPIETARIO', EN_NORTE)));
    await expect(hoja).toBeHidden();
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain('Pilates Norte');
    expect(altas).toEqual([]);
    expect(registro.sinSembrar).toEqual([]);
  });

  test('el servidor no llega a contestar: aprobar no se manda, se dice, y la reserva sigue ahí', async ({ page }) => {
    const decididas: unknown[] = [];
    await page.clock.install();
    await reabrir(page, 'por-aprobar', async () => {
      await page.route((u) => u.pathname === '/api/gestion/lista', (r) => json(r, { porAprobar: [{ reservaId: 'p0', sesionId: 'c-futura', nombre: 'Marta L.', clase: 'Reformer', inicio: clase('c-futura', 180).inicio }] }));
      await page.route((u) => u.pathname === '/api/reservas/resolver-pendiente', (r) => { decididas.push(r.request().postDataJSON()); return json(r, { ok: true, estado: 'CONFIRMADA' }); });
    });
    const aprobar = page.getByRole('button', { name: 'Aprobar a Marta L.' });
    await aprobar.tap();
    await page.waitForTimeout(500);
    await page.clock.fastForward(16_000);
    await expect(page.getByText('aún no hemos podido comprobar tu sesión')).toBeVisible();
    await expect(page.getByTestId('por-aprobar')).toHaveCount(1);
    // Y sigue sin confirmarse: el segundo intento tampoco se manda.
    await aprobar.tap();
    await page.waitForTimeout(500);
    expect(decididas).toEqual([]);
  });

  test('las cifras ya son de otra sede y la sesión no contesta: no se queda recargando', async ({ page }) => {
    await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
    await page.goto('/manager/hoy');
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    await page.route((u) => u.pathname === '/api/gestion/negocio', (r) => json(r, { studioId: 'studio-norte' }));
    await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => json(r, { error: 'caído' }, 500));
    await page.reload();
    await expect(page.getByText('No hemos podido abrir tu estudio')).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(page.getByText('No hemos podido abrir tu estudio'), 'y ahí se queda').toBeVisible();
  });

  test('el segundo paso caduca con la app abierta: al volver, a verificarlo', async ({ page }) => {
    const opciones: Parameters<typeof montar>[1] = { marcoApagado: true, rol: 'PROPIETARIO' };
    await montar(page, opciones);
    await page.goto('/manager/hoy');
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    opciones.sesion = 'doble-factor';
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await expect(page).toHaveURL(/\/verificar-acceso\?volver=/);
  });

  test('con mala cobertura no se manda a verificar nada: sin saber si falta, se queda donde estaba', async ({ page }) => {
    await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
    // Una cuenta con la verificación en dos pasos puesta: sin red no se puede saber si este dispositivo ya la pasó.
    await page.addInitScript((k) => {
      const parte = (d: object) => btoa(JSON.stringify(d)).replace(/=+$/, '');
      const s = JSON.parse(localStorage.getItem(k)!) as { user: object };
      localStorage.setItem(k, JSON.stringify({
        ...s, access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ aal: 'aal1', exp: 4102444800 })}.eHg`,
        user: { ...s.user, factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] },
      }));
    }, STORAGE_KEY);
    await page.goto('/manager/hoy');
    await expect(barra(page)).toBeVisible({ timeout: 60_000 });
    await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => r.abort('internetdisconnected'));
    const cortada = page.waitForRequest((r) => r.url().includes('/api/gestion/sesion'));
    await page.reload();
    await cortada;
    await page.waitForTimeout(1_000);
    await expect(barra(page)).toBeVisible();
    await expect(page).toHaveURL(HOY);
  });

  test('ya no está en el equipo: se dice, y de ese estudio no queda nada guardado', async ({ page }) => {
    const { contestar } = await reabrir(page, 'hoy');
    expect((await guardado(page)).length).toBeGreaterThan(0);
    await page.route('**/auth/v1/user**', (r) => json(r, { id: UID, aud: 'authenticated', role: 'authenticated', email: 'equipo@example.com' }));
    contestar((r) => json(r, { error: 'No autorizado' }, 401));
    await expect(barra(page)).toHaveCount(0);
    expect(await guardado(page)).toEqual([]);
  });

  test('lo que se guarda mientras tanto espera a la respuesta, y no lo pisa', async ({ page }) => {
    const { contestar, registro } = await reabrir(page, 'ajustes');
    const qr = page.getByRole('switch', { name: 'Control de acceso con QR' });
    await expect(qr).not.toBeChecked();
    await qr.tap();
    await page.waitForTimeout(500);
    expect(registro.delEstudio, 'aún puede no ser suya').toEqual([]);
    contestar((r) => r.fallback());
    await expect(qr).toBeChecked();
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain('"qrAcceso":true');
    // El servidor ya lo tiene guardado: al recargar contesta lo mismo.
    await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => json(r, suSesion('PROPIETARIO', { qrAcceso: true })));
    await page.goto('/manager/hoy');
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toBeVisible();
  });

  test('cierran el estudio por no pagar: no queda nada guardado, conteste quien conteste antes', async ({ page }) => {
    let bloqueado = false;
    // Con otro estudio no se le manda fuera: se queda en esta página, que es donde la sesión llega después.
    await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'PROPIETARIO' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'PROPIETARIO' }] });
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
