import { test, expect, type Page } from '@playwright/test';
import { AHORA, SLUG, fixtureSociaLista } from './socia-lista';
import { tokenDeSesion } from './enlace-de-correo';

// Una alumna que se da de alta en la app del estudio recibe un correo con un
// CÓDIGO de 6 cifras, no un enlace: las plantillas del proyecto solo traen el
// código. La pantalla le decía «te hemos enviado un enlace» y no tenía dónde
// escribirlo, así que ninguna alumna nueva podía terminar el alta (lo reportó un
// estudio probándolo).
//
// Desde P08 (5-oct-2026) el alta es la misma puerta que entrar: correo → código
// en casillas → «Tus datos» (nombre y la privacidad del estudio), sin contraseña.

const base = `/portal/${SLUG}`;
const CODIGO_BUENO = '482913';

type Contadores = { envios: number; intentos: string[]; fichas: Record<string, unknown>[] };

async function montar(page: Page): Promise<Contadores> {
  const c: Contadores = { envios: 0, intentos: [], fichas: [] };
  // SIN sesión sembrada: es una alumna nueva.
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: 'studio-test' }) }));
  await page.route('**/api/theme**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }) }));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureSociaLista()) }));
  await page.route('**/api/public/aforo**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sesionIds: [], aforoReservas: [] }) }));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], unread: 0 }) }));
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  // Sin ficha hasta que se firme el alta; después, la ficha nueva.
  await page.route((u) => u.pathname === '/api/public/session', (r) => (c.fichas.length
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: 'socio-nueva', nombre: 'Ana Nueva', email: 'nueva@example.com' }) })
    : r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"sin ficha"}' })));
  await page.route((u) => u.pathname === '/api/public/socio', (r) => {
    c.fichas.push(JSON.parse(r.request().postData() ?? '{}'));
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'socio-nueva' }) });
  });
  // gotrue: el correo con el código (crea la cuenta si no existe; no abre sesión).
  await page.route('**/auth/v1/otp*', (r) => {
    c.envios++;
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  await page.route('**/auth/v1/user*', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: 'auth-nueva', email: 'nueva@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-24T10:00:00Z' }) }));
  await page.route('**/api/auth/otp/verificar', (r) => {
    const { email, token } = r.request().postDataJSON() as { email: string; token: string };
    c.intentos.push(token);
    if (email === 'nueva@example.com' && token === CODIGO_BUENO) {
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, session: { access_token: tokenDeSesion('auth-nueva'), refresh_token: 'e2e-refresh' } }) });
    }
    return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'El código no es correcto o ha caducado. Comprueba el código o solicita uno nuevo.', errorCode: 'INVALIDO' }) });
  });
  return c;
}

/**
 * Abre la puerta, escribe el correo y pide el código hasta que salen las
 * casillas. El campo solo se habilita tras hidratar; `fill` espera esa señal.
 * Cada envío debe conservar la ruta de entrada, incluido su `?next=`.
 */
async function pedirCodigo(page: Page, ruta: string) {
  await page.goto(`${base}${ruta}`, { waitUntil: 'domcontentloaded' });
  const entrada = new URL(`${base}${ruta}`, page.url()).href;
  const codigo = page.getByTestId('codigo-correo');
  await expect(async () => {
    await page.getByLabel('Tu correo').fill('nueva@example.com');
    await expect(page).toHaveURL(entrada);
    await page.getByRole('button', { name: 'Seguir', exact: true }).click();
    await expect(codigo).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  return codigo;
}

// Inicio y las clases se miran sin ficha (`abiertaSinFicha`); «Tus datos» sale cuando iba a una pantalla que la pide.
const ENTRAR_AL_PERFIL = `/acceso/login?next=${encodeURIComponent(`${base}/perfil`)}`;

/** «Tus datos»: el nombre y el consentimiento, que es lo único que le falta a una alumna nueva. */
async function rellenarTusDatos(page: Page) {
  await expect(page).toHaveURL(/\/acceso\/registro\?firma=1/, { timeout: 30_000 });
  await page.getByLabel('Nombre').fill('Ana Nueva', { timeout: 30_000 });
  await page.getByRole('checkbox', { name: /Acepto las condiciones y la política de privacidad/ }).click();
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

test.describe('Alta de cliente con el código del correo', () => {
  test.describe.configure({ timeout: 120_000 });
  // En el build, las navegaciones pasan por el service worker y `page.route` no
  // las ve: sin esto no se puede retrasar la de /acceso/verificar.
  test.use({ serviceWorkers: 'block' });

  test('pide el código, escribe sus datos y queda dada de alta en el estudio', async ({ page }) => {
    const c = await montar(page);
    const codigo = await pedirCodigo(page, ENTRAR_AL_PERFIL);

    // La pantalla pide el código, no promete un enlace que no llega.
    await expect(page.getByText(/Te hemos mandado un código/)).toBeVisible();
    await expect(page.getByText(/te hemos enviado un enlace/i)).toHaveCount(0);
    expect(c.envios, 'el correo tenía que salir de gotrue').toBeGreaterThan(0);

    // El autocompletado del móvil lo pone de golpe; con las seis cifras se comprueba solo.
    await codigo.fill(CODIGO_BUENO);
    await rellenarTusDatos(page);

    // Con la sesión abierta, se firma el alta en el estudio con lo que escribió.
    await expect.poll(() => c.fichas.length, { timeout: 30_000 }).toBe(1);
    expect(c.fichas[0].nombre).toBe('Ana Nueva');
    expect(c.intentos).toEqual([CODIGO_BUENO]);
    // Y sale de las pantallas de acceso.
    await expect(page).not.toHaveURL(/\/acceso\//, { timeout: 30_000 });
  });

  test('tras el código y sus datos NO le pide «elige tu contraseña»', async ({ page }) => {
    // Mientras se firmaba el alta (2-3 s en un móvil real), la pantalla pintaba
    // su formulario de contraseña por defecto, y la alumna dudaba de si tenía
    // que poner una. Se retrasa la firma a propósito para que ese rato exista.
    const c = await montar(page);
    await page.route((u) => u.pathname === '/api/public/socio', async (r) => {
      await new Promise((fin) => setTimeout(fin, 2_500));
      c.fichas.push(JSON.parse(r.request().postData() ?? '{}'));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'socio-nueva' }) });
    });
    // Anota qué llega a pintarse en CUALQUIER momento, no solo al final.
    await page.addInitScript(() => {
      const w = window as unknown as { __vioElegir?: boolean; __vioEspera?: boolean; __vioAntigua?: boolean };
      new MutationObserver(() => {
        const texto = document.body?.innerText ?? '';
        if (texto.includes('Elige tu contraseña')) w.__vioElegir = true;
        if (texto.includes('Entrando en') || texto.includes('preparando tu cuenta')) w.__vioAntigua = true;
        if (document.querySelector('.st-entrada [role="status"]')) w.__vioEspera = true;
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    const codigo = await pedirCodigo(page, ENTRAR_AL_PERFIL);
    await codigo.fill(CODIGO_BUENO);
    await rellenarTusDatos(page);

    await expect.poll(() => c.fichas.length, { timeout: 30_000 }).toBe(1);
    await expect(page).not.toHaveURL(/\/acceso\//, { timeout: 30_000 });
    const visto = await page.evaluate(() => {
      const w = window as unknown as { __vioElegir?: boolean; __vioEspera?: boolean; __vioAntigua?: boolean };
      return { elegir: !!w.__vioElegir, espera: !!w.__vioEspera, antigua: !!w.__vioAntigua };
    });
    expect(visto.elegir, 'no puede pedirle una contraseña que nadie le ha pedido').toBe(false);
    // Y mientras tanto, la espera de la marca del estudio, no la pantalla antigua.
    expect(visto.espera, 'el rato de espera tiene que verse').toBe(true);
    expect(visto.antigua, 'no puede volver la pantalla antigua de «Entrando en…»').toBe(false);
  });

  test('tras el código no asoma «Tus datos» a quien va a mirar Inicio', async ({ page }) => {
    // La sesión se abre con la pantalla aún en /registro y el formulario se
    // pintaba mientras se navegaba. Se retrasa esa navegación para que el rato exista.
    const c = await montar(page);
    let retrasadas = 0;
    await page.route((u) => u.pathname.endsWith('/acceso/verificar'), async (r) => {
      retrasadas++;
      await new Promise((fin) => setTimeout(fin, 2_500));
      await r.continue();
    });
    await page.addInitScript(() => {
      const w = window as unknown as { __vioTusDatos?: boolean };
      new MutationObserver(() => {
        // Por la casilla y no por el título, que cambia según lo que ya se sepa de ella.
        if (document.querySelector('[role="checkbox"][aria-label^="Acepto las condiciones"]')) w.__vioTusDatos = true;
      }).observe(document, { childList: true, subtree: true });
    });
    const codigo = await pedirCodigo(page, '/acceso/registro');
    await codigo.fill(CODIGO_BUENO);

    await expect(page).not.toHaveURL(/\/acceso\//, { timeout: 30_000 });
    // Sin esto, el rojo podría no llegar nunca: la espera tiene que haber ocurrido.
    expect(retrasadas, 'la navegación tenía que retrasarse').toBeGreaterThan(0);
    expect(await page.evaluate(() => !!(window as unknown as { __vioTusDatos?: boolean }).__vioTusDatos)).toBe(false);
    expect(c.fichas).toHaveLength(0);
  });

  test('si la sesión se abre en OTRA pestaña, esta deja las casillas y pide «Tus datos»', async ({ page, context }) => {
    await montar(page);
    await page.route('**/auth/v1/token*', (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }) }));
    await pedirCodigo(page, '/acceso/registro');
    // Antes, un intento con contraseña que falla: la puerta no puede quedarse
    // creyendo que es ella quien está abriendo la sesión.
    await page.getByRole('button', { name: 'Usar mi contraseña' }).click();
    await page.getByLabel('Contraseña').fill('no-es-esta');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByTestId('error-acceso')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Entrar con un código' }).click();
    await expect(page.getByTestId('codigo-correo')).toBeVisible();

    const otra = await context.newPage();
    await montar(otra);
    const suCodigo = await pedirCodigo(otra, '/acceso/login');
    await suCodigo.fill(CODIGO_BUENO);

    await expect(page.getByRole('checkbox', { name: /Acepto las condiciones/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('codigo-correo')).toHaveCount(0);
  });

  test('quien ya tenía sesión y no tiene ficha sigue viendo «Tus datos»', async ({ page }) => {
    await montar(page);
    await page.addInitScript((token) => {
      localStorage.setItem('sb-portal-auth', JSON.stringify({
        access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999,
        user: { id: 'auth-nueva', email: 'nueva@example.com', aud: 'authenticated', role: 'authenticated' },
      }));
    }, tokenDeSesion('auth-nueva'));
    await page.goto(`${base}/acceso/registro?ref=socio-quien-invita`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('checkbox', { name: /Acepto las condiciones/ })).toBeVisible({ timeout: 30_000 });
  });

  test('un código equivocado lo dice y no da de alta a nadie', async ({ page }) => {
    const c = await montar(page);
    const codigo = await pedirCodigo(page, '/acceso/registro');
    await codigo.fill('000000');

    await expect(page.getByText(/Ese código no es/)).toBeVisible();
    // Sin esto, «no dio de alta» podría ser «ni lo intentó».
    expect(c.intentos, 'el código tenía que comprobarse en el servidor').toEqual(['000000']);
    expect(c.fichas).toHaveLength(0);
    await expect(page).toHaveURL(/\/acceso\/registro/);
    await expect(page.getByRole('checkbox', { name: /Acepto las condiciones/ })).toHaveCount(0);
  });

  test('desde «Entra en…» con un email nuevo también: código y, después, sus datos', async ({ page }) => {
    // Con un email sin cuenta, el código crea la cuenta: entrar y darse de alta
    // es la misma puerta.
    const c = await montar(page);
    const codigo = await pedirCodigo(page, ENTRAR_AL_PERFIL);
    expect(c.envios, 'tenía que salir el correo').toBeGreaterThan(0);
    await codigo.fill(CODIGO_BUENO);

    // Con sesión y sin ficha ni firma, le pide lo único que falta: su nombre y el consentimiento.
    await expect(page).toHaveURL(/\/acceso\/registro\?firma=1/, { timeout: 30_000 });
    expect(c.intentos).toEqual([CODIGO_BUENO]);
  });

  test('quien va sin cuenta a una pantalla que pide ficha se une y acaba en ESA pantalla', async ({ page }) => {
    const c = await montar(page);
    // La guardia manda a entrar recordando a dónde iba. (Una clase se mira sin ficha: el describe de abajo.)
    await page.goto(`${base}/mis-reservas`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/acceso\/login\?next=/, { timeout: 60_000 });
    const codigo = page.getByTestId('codigo-correo');
    await expect(async () => {
      await page.getByLabel('Tu correo').fill('nueva@example.com');
      await page.getByRole('button', { name: 'Seguir', exact: true }).click();
      await expect(codigo).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await codigo.fill(CODIGO_BUENO);
    await rellenarTusDatos(page);
    await expect.poll(() => c.fichas.length, { timeout: 30_000 }).toBe(1);
    await expect(page).toHaveURL(new RegExp(`${base}/mis-reservas$`), { timeout: 30_000 });
  });
});

test.describe('App nueva: se entra a mirar y la ficha se crea al reservar', () => {
  test.describe.configure({ timeout: 120_000 });

  test('entra sin rellenar nada y solo al reservar se crea su ficha', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
    // La clase del fixture es de agosto: el reloj, el de su día.
    await page.clock.setFixedTime(new Date(AHORA));
    const c = await montar(page);
    const reservas: unknown[] = [];
    await page.route((u) => u.pathname === '/api/public/reserva', (r) => {
      reservas.push(r.request().postDataJSON());
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, estado: 'CONFIRMADA', id: 'res-nueva' }) });
    });
    const clase = fixtureSociaLista().sesiones[0].id;
    await page.goto(`${base}/reservar/${clase}`, { waitUntil: 'domcontentloaded' });
    const codigo = page.getByTestId('codigo-correo');
    await expect(async () => {
      await page.getByLabel('Tu correo').fill('nueva@example.com');
      await page.getByRole('button', { name: 'Seguir', exact: true }).click();
      await expect(codigo).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await codigo.fill(CODIGO_BUENO);

    // Directa a la clase: ni «Tus datos» ni ficha.
    await expect(page).toHaveURL(new RegExp(`/reservar/${clase}$`), { timeout: 30_000 });
    const abrir = page.locator('.cta-flotante').getByRole('button');
    await expect(abrir).toBeVisible({ timeout: 30_000 });
    expect(c.fichas).toHaveLength(0);

    await abrir.click();
    const hoja = page.getByRole('dialog', { name: 'Reservar clase' });
    await expect(hoja.getByTestId('alta-al-reservar')).toBeVisible({ timeout: 30_000 });
    const confirmar = hoja.getByRole('button', { name: /^(Confirmar|Reservar)/ });

    // Sin aceptar las condiciones no hay ficha ni reserva.
    await hoja.getByLabel('Tu nombre').fill('Ana Nueva');
    await confirmar.click();
    await expect(hoja.getByRole('alert')).toContainText('Acepta las condiciones');
    expect(c.fichas).toHaveLength(0);
    expect(reservas).toHaveLength(0);

    await hoja.getByRole('checkbox').check();
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/primera-reserva.png` });
    await confirmar.click();
    await expect.poll(() => reservas.length, { timeout: 30_000 }).toBe(1);
    expect(c.fichas).toHaveLength(1);
    expect(c.fichas[0].nombre).toBe('Ana Nueva');
  });
});
