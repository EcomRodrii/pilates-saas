import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';
import { DEFAULT_THEME } from '../lib/theme-schema';
import { temaAppCssText } from '../lib/student/apariencia';

/** El editor de la app enseña una sección a la vez: se elige en el árbol de la izquierda. */
const seccion = (page: import('@playwright/test').Page, nombre: string) =>
  page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: nombre, exact: true }).click();

// «Apariencia de tu app» (Configuración): elegir estilo, tipografía y color,
// verlo en la app REAL de la vista previa y publicarlo.
//
// ⚠️ Cada camino que escribe lleva su contador de peticiones: un «Publicado»
// sin petición, o un «no se pudo» sin haberlo intentado, pasarían igual.

const json = (r: Route, cuerpo: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

async function preparar(
  page: Page, publicar: (cuerpo: { campos: Record<string, unknown> }) => { status: number; cuerpo: unknown },
  // Un estudio que ya publicó su apariencia. `sinActivar`: color elegido pero sin esa señal.
  { sinActivar = false }: { sinActivar?: boolean } = {},
) {
  await montar(page);
  // El estudio con el plan que incluye la marca y la suscripción activa.
  await page.route('**/rest/v1/studios**', (r) => json(r, {
    id: 'studio-test', nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: 'auth-e2e-duena',
    plan: 'ESTUDIO', subscription_status: 'active', moneda: 'EUR', iva_por_defecto: 21,
  }));
  const envios: { campos: Record<string, unknown>; conoceBotonContraste?: boolean }[] = [];
  const escriturasStudio: Record<string, unknown>[] = [];
  await page.route((u) => u.pathname.startsWith('/rest/v1/studios'), async (r) => {
    if (r.request().method() === 'PATCH') {
      escriturasStudio.push(r.request().postDataJSON() as Record<string, unknown>);
      return json(r, [{ id: 'studio-test' }]);
    }
    return r.fallback();
  });
  await page.route((u) => u.pathname === '/api/theme', (r) => json(r, { ...DEFAULT_THEME, primary: '#666DCC', ...(sinActivar ? {} : { appAlumnaServidor: 1 }) }));
  await page.route((u) => u.pathname === '/api/theme/publish', async (r) => {
    const cuerpo = r.request().postDataJSON() as { campos: Record<string, unknown>; conoceBotonContraste?: boolean };
    envios.push(cuerpo);
    const res = publicar(cuerpo);
    return json(r, res.cuerpo, res.status);
  });
  return { envios, escriturasStudio };
}

/** Nombre de la alumna con la que entra la vista previa: el saludo de Inicio lo lleva. */
const ALUMNA = 'Cliente Prueba';

/** El saludo de Inicio sin nombre: el de la propietaria, que no es alumna. */
// El saludo de Inicio desde la maqueta de oct-2026: «Hola» sin sesión, «Hola, <nombre de pila>» con ella.
const SALUDO = '(Hola|Buenos días|Buenas tardes|Buenas noches)';
const SALUDO_SIN_NOMBRE = new RegExp(`^${SALUDO}$`);
const SALUDO_ALUMNA = new RegExp(`^${SALUDO}, ${ALUMNA.split(' ')[0]}$`);
const VISTA_PREVIA = 'iframe[title="Vista previa de la app de tus clientes"]';

/** Sesión ficticia para comprobar dos contratos separados: el iframe seguro la
 * ignora; la app real fuera del iframe la resuelve y conserva su saludo personal.
 * Se registra después de preparar para ganar al comodín público del panel.
 */
async function conAlumna(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: 'auth-e2e-alumna', email: 'alumna@example.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  });
  let sesiones = 0;
  await page.route((u) => u.pathname === '/api/public/session', (r) => {
    sesiones++;
    return json(r, { socioId: 'socio-e2e-alumna', nombre: ALUMNA, email: 'alumna@example.com' });
  });
  return { sesiones: () => sesiones };
}

// Sin elegir estilo, la capa nueva (la única) pinta su gris de serie; el crema de la paleta solo llega si se elige.
const FONDO_DE_SERIE = '#F1F1F3';

/** El `--background` que ve la app dentro del iframe de la vista previa. */
async function fondoDeLaApp(page: Page) {
  const marco = page.frameLocator(VISTA_PREVIA);
  await marco.locator('.student-app').first().waitFor({ timeout: 60_000 });
  return marco.locator('.student-app').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--background').trim().toUpperCase());
}

test.describe('Apariencia de tu app', () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ viewport: { width: 1440, height: 950 } });

  test('color elegido pero sin activar: se puede publicar sin tocar nada y viaja la apariencia', async ({ page }) => {
    const { envios } = await preparar(page, (c) => ({ status: 200, cuerpo: { ...DEFAULT_THEME, primary: '#666DCC', appAlumnaServidor: 1, ...c.campos } }), { sinActivar: true });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Guardado. Tus clientes ya ven tu app así.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'false');
    // No queda nada por publicar.
    expect(Object.keys(envios[0].campos)).toEqual(['appAlumna']);
  });

  test('elegir un estilo lo pinta en la vista previa y «Publicar» lo manda', async ({ page }) => {
    const { envios } = await preparar(page, (c) => ({ status: 200, cuerpo: { ...DEFAULT_THEME, primary: '#666DCC', appAlumnaServidor: 1, ...c.campos } }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    // Con reintento, como las demás lecturas del fondo: `--background` sale de
    // `student.css`, una hoja EXTERNA, y entre que el iframe pinta `.student-app`
    // y que esa hoja carga la propiedad vale ''. Leerlo una sola vez fallaba a
    // ratos (CI de main, 28-sep: rojo a la primera en esta línea).
    await expect.poll(() => fondoDeLaApp(page)).toBe(FONDO_DE_SERIE);

    await page.getByRole('radio', { name: /Arena/ }).click();
    await seccion(page, 'Tipografía');
    await page.getByRole('radio', { name: /Serena/ }).click();
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
    await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'true');
    await expect.poll(() => fondoDeLaApp(page)).toBe('#F4EEE5');

    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Guardado. Tus clientes ya ven tu app así.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'false');
    expect(envios.length).toBe(1);
    // Solo lo que ha cambiado: ni el color ni el secundario viajan si no se tocaron.
    expect(envios[0].campos).toEqual({
      appAlumna: { estilo: 'arena', tipografia: 'serena', marca: 'suave', boton: 'tinta', encuadre: null },
    });
    // Sin este indicador el servidor trataría al editor actual como una pestaña anterior.
    expect(envios[0].conoceBotonContraste).toBe(true);
  });

  test('el banner se ve en la vista previa mientras se escribe y «Guardar» lo publica', async ({ page }) => {
    const { envios } = await preparar(page, (c) => ({ status: 200, cuerpo: { ...DEFAULT_THEME, appAlumnaServidor: 1, ...c.campos } }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    const marco = page.frameLocator(VISTA_PREVIA);
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toBeVisible({ timeout: 60_000 });
    await seccion(page, 'Banner');
    await expect(marco.getByTestId('banner-inicio')).toHaveCount(0);

    await page.getByRole('button', { name: 'Añadir banner' }).click();
    await page.getByLabel('Título del banner').fill('Semana de puertas abiertas');
    await expect(marco.getByTestId('banner-inicio')).toContainText('Semana de puertas abiertas');

    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect.poll(() => envios.length).toBe(1);
    expect(envios[0].campos.appBanner).toMatchObject({ titulo: 'Semana de puertas abiertas', destino: 'reservar', imagenUrl: null });
  });

  test('elegir Carbón y «Publicar»: la vista previa lee los colores oscuros y el tema viaja', async ({ page }) => {
    const { envios } = await preparar(page, (c) => ({ status: 200, cuerpo: { ...DEFAULT_THEME, primary: '#666DCC', appAlumnaServidor: 1, ...c.campos } }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled({ timeout: 60_000 });
    await expect.poll(() => fondoDeLaApp(page)).toBe(FONDO_DE_SERIE);

    await page.getByRole('radio', { name: /Carbón/ }).click();
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
    await expect.poll(() => fondoDeLaApp(page)).toBe('#17181B');
    const texto = await page.frameLocator(VISTA_PREVIA).locator('.student-app').first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--noche-texto').trim().toUpperCase());
    expect(texto).toBe('#F2F3F5');

    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Guardado. Tus clientes ya ven tu app así.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'false');
    expect(envios.length).toBe(1);
    expect((envios[0].campos.appAlumna as { estilo: string }).estilo).toBe('carbon');
  });

  test('«Instalar en el móvil»: enseña el nombre, el enlace del estudio y su QR, y «Copiar» copia de verdad', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });

    await seccion(page, 'Instalar');
    const bloque = page.getByTestId('app-en-el-movil');
    await expect(bloque).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('nombre-app')).toHaveText('Pilates Centro');
    const enlace = (await page.getByTestId('enlace-app').textContent())?.trim() ?? '';
    expect(enlace).toMatch(/\/portal\/pilates-centro$/);
    await expect(page.getByTestId('qr-app').locator('svg')).toBeVisible();
    // No promete la tienda: es la app web instalable.
    await expect(bloque).toContainText('No está en la App Store ni en Google Play');

    await page.getByTestId('copiar-enlace-app').click();
    await expect(page.getByTestId('copiado-app')).toHaveText('Copiado.');
    // «Copiado» solo vale si el portapapeles lo tiene de verdad.
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(enlace);
  });

  test('botones y detalles en otro color: se avisa si hay que ajustarlo y se publica tal como se eligió', async ({ page }) => {
    const { envios } = await preparar(page, (c) => ({ status: 200, cuerpo: { ...DEFAULT_THEME, primary: '#666DCC', appAlumnaServidor: 1, ...c.campos } }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled({ timeout: 60_000 });
    await seccion(page, 'Colores');
    const botones = page.getByRole('radiogroup', { name: 'Color del botón principal' }).or(page.getByRole('group', { name: 'Color del botón principal' }));
    await botones.getByText('Otro').click();
    await page.getByRole('textbox', { name: 'Color de los botones en hexadecimal' }).fill('#FDE68A');
    await expect(page.getByText('Se conserva el fondo #FDE68A.', { exact: false })).toBeVisible();
    const detalles = page.getByRole('radiogroup', { name: 'Color de los detalles' }).or(page.getByRole('group', { name: 'Color de los detalles' }));
    await detalles.getByText('Otro').click();
    await page.getByRole('textbox', { name: 'Color de los detalles de tu app en hexadecimal' }).fill('#7C3AED');
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
    if (process.env.CAPTURAS) {
      await page.getByRole('textbox', { name: 'Color de los detalles de tu app en hexadecimal' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.CAPTURAS}/editor.png` });
    }
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect.poll(() => envios.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    expect(envios[0].campos.appAlumna).toMatchObject({ boton: 'propio', botonColor: '#FDE68A', acento: '#7C3AED' });
  });

  test('si el servidor lo rechaza, lo dice y los cambios siguen sin publicar', async ({ page }) => {
    const { envios } = await preparar(page, () => ({ status: 422, cuerpo: { errores: [{ mensaje: 'Ese color no se lee sobre el fondo.', categoriaId: 'color-marca' }] } }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('radio', { name: /Rubor/ }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Ese color no se lee sobre el fondo.' })).toBeVisible({ timeout: 30_000 });
    expect(envios.length).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
  });

  test('el titular de la entrada se guarda y la vista previa salta a esa pantalla', async ({ page }) => {
    const { escriturasStudio } = await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    await conAlumna(page);
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    // Arranca en Inicio DE VERDAD. Sin esto el `.st-entrada-tarjeta` del final ya
    // estaba ahí desde el principio (el login) y el «salta» no probaba nada.
    const marco = page.frameLocator(VISTA_PREVIA);
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toBeVisible({ timeout: 60_000 });
    await expect(marco.locator('.st-entrada-tarjeta')).toHaveCount(0);

    await seccion(page, 'Entrada');
    await page.getByLabel('Titular de la entrada').fill('Respira.\nEmpieza.');
    await page.getByRole('button', { name: 'Guardar el titular' }).click();
    await expect(page.getByText('Titular guardado. Ya se lee en tu entrada.')).toBeVisible({ timeout: 30_000 });
    // Verde por no haber escrito nada no vale.
    expect(escriturasStudio.length).toBe(1);
    expect(escriturasStudio[0]).toMatchObject({ titulo_acceso: 'Respira.\nEmpieza.' });
    // Y se enseña dónde se lee: la vista previa pasa a la pantalla de entrada.
    await expect(page.getByRole('radio', { name: 'Entrada', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(marco.locator('.st-entrada-tarjeta')).toBeVisible({ timeout: 60_000 });
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toHaveCount(0);
  });

  test('la vista previa cambia entre Inicio y Entrada, sin que el propietario sea cliente', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    // Lo que pida la app del iframe a `/api/public/*`: el catálogo sí, y SIN token.
    // Enseñar Inicio no puede hacerse pasar por nadie.
    const publicas: { ruta: string; conToken: boolean }[] = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.pathname.startsWith('/api/public/')) publicas.push({ ruta: u.pathname, conToken: !!req.headers().authorization });
    });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    const marco = page.frameLocator(VISTA_PREVIA);
    // Primero lo que SÍ es Inicio —su saludo—, y solo entonces la ausencia de
    // la entrada: un `toHaveCount(0)` a secas se cumple con el iframe aún en
    // blanco, que es como este test estuvo verde sin mirar nada.
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toBeVisible({ timeout: 60_000 });
    await expect(marco.locator('.st-entrada-tarjeta')).toHaveCount(0);
    expect(page.frames().some((f) => /\/acceso\//.test(f.url()))).toBe(false);
    // Esperando a la petición, no mirando una vez: el saludo de Inicio se pinta ANTES de que la guardia resuelva y pida
    // el catálogo (la portada no espera a los datos), así que comprobarlo en el mismo instante era una carrera: falló
    // en CI, con sus dos reintentos, en el merge de #2572.
    await expect.poll(() => publicas.some((p) => p.ruta === '/api/public/studio-data'), { timeout: 30_000 }).toBe(true);
    expect(publicas.filter((p) => p.conToken)).toEqual([]);

    await page.getByRole('radio', { name: 'Entrada', exact: true }).click();
    await expect(marco.locator('.st-entrada-tarjeta')).toBeVisible({ timeout: 60_000 });
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toHaveCount(0);

    // Y de vuelta: el selector va en los dos sentidos.
    await page.getByRole('radio', { name: 'Inicio', exact: true }).click();
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toBeVisible({ timeout: 60_000 });
    await expect(marco.locator('.st-entrada-tarjeta')).toHaveCount(0);
  });

  test('«Entrada» del editor enseña la pantalla «Tus datos» de verdad y no escribe nada', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    // Con una sesión del portal abierta en este navegador: la muestra no la toca.
    await conAlumna(page);
    // Lo que escribe LA VISTA PREVIA: es del mismo origen que el panel y comparte con él `sessionStorage`,
    // así que contar sus claves contaría también las del panel.
    await page.addInitScript(() => {
      if (!location.search.includes('vista=tus-datos')) return;
      const escrito: string[] = [];
      (window as unknown as { escritoEnSesion: string[] }).escritoEnSesion = escrito;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (clave: string, valor: string) {
        if (this === window.sessionStorage) escrito.push(clave);
        original.call(this, clave, valor);
      };
    });
    const deLaSesion: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/auth/v1/user') && req.frame().url().includes('vista=tus-datos')) deLaSesion.push(req.url());
    });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    const marco = page.frameLocator(VISTA_PREVIA);
    await seccion(page, 'Entrada');
    await expect(page.getByRole('radio', { name: 'Tus datos', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(marco.locator('.st-entrada-tarjeta')).toBeVisible({ timeout: 60_000 });
    await expect(marco.getByRole('checkbox', { name: /Acepto las condiciones/ })).toHaveAttribute('aria-checked', 'false');
    await expect(marco.getByRole('checkbox', { name: /Quiero recibir novedades/ })).toHaveAttribute('aria-checked', 'false');

    await marco.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(marco.getByText('Es la vista previa de tu app', { exact: false })).toBeVisible();
    await expect(marco.getByLabel('Nombre', { exact: true })).toHaveValue('');
    await expect(marco.getByText('Has entrado como cliente@ejemplo.com.', { exact: false })).toBeVisible();
    expect(deLaSesion).toEqual([]);
    const iframe = page.frames().find((f) => f.url().includes('vista=tus-datos'));
    expect(await iframe!.evaluate(() => (window as unknown as { escritoEnSesion?: string[] }).escritoEnSesion)).toEqual([]);
  });

  test('el modo solo mirar no usa la sesión de cliente ni resuelve una ficha', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    const alumna = await conAlumna(page);
    const conToken: string[] = [];
    page.on('request', req => {
      if (new URL(req.url()).pathname.startsWith('/api/public/') && req.headers().authorization) conToken.push(req.url());
    });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    const marco = page.frameLocator(VISTA_PREVIA);
    await expect(marco.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toBeVisible({ timeout: 60_000 });
    await expect(marco.locator('.st-entrada-tarjeta')).toHaveCount(0);
    // El marco puede recorrer pantallas de la maqueta, pero nunca adopta esa
    // ficha. La misma ruta fuera del marco conserva su prueba de login abajo.
    const iframe = page.frames().find(f => f.url().includes('/portal/pilates-centro'));
    expect(iframe).toBeTruthy();
    await iframe!.goto(new URL('/portal/pilates-centro/mis-reservas', iframe!.url()).href);
    await expect(marco.locator('.student-app').first()).toBeVisible({ timeout: 30_000 });
    expect(iframe!.url()).toContain('/mis-reservas');
    await expect(marco.getByRole('heading', { name: SALUDO_ALUMNA })).toHaveCount(0);
    expect(alumna.sesiones()).toBe(0);
    expect(conToken).toEqual([]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-portal-auth') ?? '{}').access_token)).toBe('e2e-fake-token');
  });

  // El iframe solo mirar permite recorrer la maqueta sin sesión y bloquea
  // escrituras. Las rutas reales fuera del marco conservan su guardia de acceso.

  test('la vista previa de la app bloquea escrituras sin cambiar la entrada real', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    let escrituras = 0;
    await page.route('**/api/public/reservar', r => { escrituras++; return json(r, {}); });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    const marco = page.frameLocator(VISTA_PREVIA);
    await expect(marco.locator('.student-app')).toBeVisible({ timeout: 60_000 });
    const motivo = await marco.locator('.student-app').evaluate(async () => {
      try { await fetch('/api/public/reservar', { method: 'POST' }); return 'escritura permitida'; }
      catch (e) { return String(e); }
    });
    expect(motivo).toContain('Vista previa');
    expect(escrituras).toBe(0);
  });

  test('fuera de la vista previa, Inicio sin sesión sigue pidiendo entrar', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    await page.goto('/portal/pilates-centro', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/portal\/pilates-centro\/acceso\/login\?next=/, { timeout: 30_000 });
    await expect(page.locator('.st-entrada-tarjeta')).toBeVisible();
    await expect(page.getByRole('heading', { name: SALUDO_SIN_NOMBRE })).toHaveCount(0);
  });

  test('fuera del preview, la sesión de cliente conserva su Inicio personal', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    const alumna = await conAlumna(page);
    await page.goto('/portal/pilates-centro', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: SALUDO_ALUMNA })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.st-entrada-tarjeta')).toHaveCount(0);
    expect(alumna.sesiones()).toBeGreaterThan(0);
  });

  test('fuera del preview, Mis reservas sin sesión conserva el login y su destino', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    await page.goto('/portal/pilates-centro/mis-reservas', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/portal\/pilates-centro\/acceso\/login\?next=/, { timeout: 30_000 });
    expect(new URL(page.url()).searchParams.get('next')).toContain('/mis-reservas');
    await expect(page.locator('.st-entrada-tarjeta')).toBeVisible();
  });

  test('con Carbón/Editorial/botón en su color PUBLICADOS, un borrador Crema/Moderna/tinta se ve tal cual', async ({ page }) => {
    // El servidor del e2e publica el tema de serie, así que lo publicado se
    // pinta a mano igual que lo hace el layout de la app: un `<style>` dentro
    // de `.student-app`, en el <body>, DESPUÉS del borrador del <head>. Antes
    // el borrador solo traía lo que difería del kit y aquí se quedaban el
    // fondo oscuro, la letra Editorial y el botón en el color de marca.
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => fondoDeLaApp(page)).toBe(FONDO_DE_SERIE);
    const publicado = temaAppCssText('#A85C72', { estilo: 'carbon', tipografia: 'editorial', marca: 'fiel', boton: 'marca', encuadre: 'arriba' });
    const marco = page.frameLocator(VISTA_PREVIA);
    await marco.locator('.student-app').first().evaluate((el, css) => {
      const s = document.createElement('style');
      s.textContent = css;
      el.prepend(s);
    }, publicado);
    const visto = () => marco.locator('.student-app').first().evaluate((el) => {
      const cs = getComputedStyle(el);
      const v = (p: string) => cs.getPropertyValue(p).trim();
      // La letra, por la familia que de verdad pinta un párrafo y un título
      // (Editorial es Libre Caslon + Figtree; Moderna, Plus Jakarta Sans).
      const p = document.createElement('p');
      const h = document.createElement('h1');
      h.className = 't-h1';
      el.append(p, h);
      const letra = `${getComputedStyle(p).fontFamily} | ${getComputedStyle(h).fontFamily}`;
      p.remove(); h.remove();
      return {
        fondo: v('--background').toUpperCase(), boton: v('--primary').toUpperCase(), portada: v('--portada-y'),
        editorial: /Figtree|Caslon/i.test(letra), jakarta: /Jakarta/i.test(letra),
        body: getComputedStyle(document.body).backgroundColor,
        esquema: getComputedStyle(document.documentElement).colorScheme,
      };
    });
    await expect.poll(visto).toEqual({
      // En la capa nueva el borrador Crema/Moderna/tinta se ve con SUS valores de serie (gris de serie, letra Inter y el
      // botón en el color de la marca del borrador, `#666DCC` ya oscurecido para leerse; #3178), no con los PUBLICADOS:
      // ni el fondo oscuro de Carbón, ni la letra Editorial, ni el botón rosa del publicado.
      fondo: FONDO_DE_SERIE, boton: '#424894', portada: '', editorial: false, jakarta: false,
      body: 'rgb(250, 249, 245)', esquema: 'light',
    });
  });

  test('con la página oculta, la vista previa lo dice en vez de enseñar el cartel sin explicación', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    let lecturas = 0;
    await page.route((u) => u.pathname === '/api/pagina-publica', (r) => {
      lecturas++;
      return json(r, { oculta: true, tieneClave: false });
    });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('aviso-pagina-oculta-apariencia')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('aviso-pagina-oculta-apariencia')).toContainText('Tu página está oculta');
    expect(lecturas).toBeGreaterThan(0);
  });

  test('con la página visible (o sin saberlo), no hay aviso de página oculta', async ({ page }) => {
    await preparar(page, () => ({ status: 200, cuerpo: DEFAULT_THEME }));
    let lecturas = 0;
    await page.route((u) => u.pathname === '/api/pagina-publica', (r) => {
      lecturas++;
      return json(r, { oculta: false, tieneClave: false });
    });
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => lecturas, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('aviso-pagina-oculta-apariencia')).toHaveCount(0);
  });

  test('«Descartar» vuelve a lo publicado, también en la vista previa', async ({ page }) => {
    const { envios } = await preparar(page, () => ({ status: 500, cuerpo: {} }));
    await ir(page, 'configuracion/apariencia');
    await expect(page.getByRole('combobox', { name: 'Página que editas' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    await page.getByRole('radio', { name: /Piedra/ }).click();
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
    await expect.poll(() => fondoDeLaApp(page)).toBe('#E6EAE5');
    await page.getByRole('button', { name: 'Descartar apariencia' }).click();
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
    await expect.poll(() => fondoDeLaApp(page)).toBe(FONDO_DE_SERIE);
    await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'false');
    expect(envios).toEqual([]);
  });
});
