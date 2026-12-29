import { test, expect, type Page } from '@playwright/test';
import { tokenDeSesion } from './enlace-de-correo';

// La entrada de la app de iOS (`/app`, rediseño del 4-oct-2026): se entra con el
// email y su contraseña o un código (`AccesoNuevo`); con sesión, a sus estudios. Cada camino cuenta lo que pide de verdad: un «no ha pasado nada» sin
// contador puede ser verde por no haber intentado nada (e2e/socia-lista.ts).

test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 120_000 });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };

const ESTUDIOS = [
  { slug: 'alba-pilates', nombre: 'Alba Pilates', como: 'alumna', ciudad: 'Valencia', icono: '/icono-estudio?inicial=A&color=%237A8B6F&size=192' },
  { slug: 'nucleo-reformer', nombre: 'Núcleo Reformer', como: 'las-dos', ciudad: 'Madrid', icono: '/icono-estudio?inicial=N&color=%23B4537E&size=192' },
];

const FACTOR = { id: 'fac-1', factor_type: 'totp', status: 'verified', friendly_name: 'Tentare', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };

/** gotrue y el usuario, mockeados; `conSesion` siembra una sesión ya abierta (con `conFactor`, con la verificación en dos pasos activada). */
async function montar(page: Page, { conSesion = false, conFactor = false } = {}) {
  const usuario = conFactor ? { ...USUARIO, factors: [FACTOR] } : USUARIO;
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(usuario)));
  if (conSesion) {
    await page.addInitScript(([token, usuario]) => {
      localStorage.setItem('sb-portal-auth', JSON.stringify({
        access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario,
      }));
    }, [tokenDeSesion('auth-lucia'), usuario] as const);
  }
}

/** `/api/app/mis-estudios` con la respuesta que se pida, contando las veces. */
async function misEstudios(page: Page, responder: () => { status: number; body: unknown }) {
  const n = { pedidas: 0 };
  await page.route('**/api/app/mis-estudios*', (r) => { n.pedidas++; const x = responder(); return r.fulfill(json(x.body, x.status)); });
  return n;
}

test('sin sesión: el email y el código la meten, y la saluda con sus estudios', async ({ page }) => {
  await montar(page);
  const pedidos: { create_user?: boolean; email?: string }[] = [];
  await page.route('**/auth/v1/otp*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    pedidos.push(r.request().postDataJSON());
    return r.fulfill(json({}));
  });
  const intentos: string[] = [];
  await page.route('**/api/auth/otp/verificar', (r) => {
    const { token } = r.request().postDataJSON() as { token: string };
    intentos.push(token);
    return token === '482913'
      ? r.fulfill(json({ ok: true, session: { access_token: tokenDeSesion('auth-lucia'), refresh_token: 'e2e-refresh' } }))
      : r.fulfill(json({ error: 'El código no es correcto o ha caducado.' }, 400));
  });
  const n = await misEstudios(page, () => ({ status: 200, body: { estudios: ESTUDIOS, nombre: 'Lucía' } }));

  await page.goto('/app');
  // Primero, la bienvenida: registrarse o iniciar sesión.
  await expect(page.getByTestId('bienvenida')).toBeVisible({ timeout: 60_000 });
  // La privacidad, a la vista en el alta antes de continuar.
  await page.getByRole('button', { name: 'Registrarse' }).click();
  await expect(page.getByRole('link', { name: 'política de privacidad' })).toHaveAttribute('href', '/privacidad');
  await expect(page.getByRole('link', { name: 'términos de uso' })).toHaveAttribute('href', '/terminos');
  await page.getByRole('button', { name: 'Atrás' }).click();
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByLabel('Email').fill('lucia@example.com');
  await page.getByRole('button', { name: 'Entrar con un código por email' }).click();

  await expect(page.getByRole('heading', { name: 'Verifica tu email' })).toBeVisible({ timeout: 30_000 });
  // Un solo correo, y entrar con código no crea cuentas: el alta va por «Registrarse».
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ email: 'lucia@example.com', create_user: false });

  // Un código mal: lo dice y no entra.
  await page.getByTestId('codigo-correo').fill('111111');
  await expect(page.getByText('El código no es correcto o ha caducado.')).toBeVisible();
  expect(n.pedidas).toBe(0);

  // Con las seis cifras buenas entra sola, sin pulsar.
  await page.getByTestId('codigo-correo').fill('482913');
  // Con varios estudios, a su Inicio.
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(intentos).toEqual(['111111', '482913']);
  expect(n.pedidas).toBeGreaterThan(0);
  await expect(page.locator('[data-estudio]')).toHaveCount(2);
  // Cada uno lleva a su app: quien además es instructora entra como clienta (`rutaDeEntrada`).
  await expect(page.locator('[data-estudio="alba-pilates"]')).toHaveAttribute('href', '/portal/alba-pilates');
  await expect(page.locator('[data-estudio="nucleo-reformer"]')).toHaveAttribute('href', '/portal/nucleo-reformer');
});

test('con la verificación en dos pasos sin pasar: pide el código, no la manda a entrar otra vez', async ({ page }) => {
  await montar(page, { conSesion: true, conFactor: true });
  const n = await misEstudios(page, () => ({ status: 403, body: { error: 'doble_factor_requerido' } }));
  let usar = 0;
  await page.route('**/api/auth/dispositivo-confianza/usar', (r) => { usar++; return r.fulfill(json({ confiada: false, nueva: false })); });
  await page.route('**/api/auth/doble-factor-correo/enviar', (r) => r.fulfill(json({ enviado: true })));

  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible({ timeout: 60_000 });
  // Lo decide antes de pedir sus estudios: una sesión confiada `aal1` los habría recibido sin código.
  expect(n.pedidas).toBe(0);
  // Con factor activo se pide el código de la app; el dispositivo recordado no se presenta.
  await expect(page.getByText(/Abre tu app de autenticación/)).toBeVisible();
  expect(usar).toBe(0);
  await expect(page.getByTestId('bienvenida')).toHaveCount(0);
});

test('«Cambiar de estudio» (?elegir=1) lleva a su Inicio aunque solo tenga uno, sin meterla en él', async ({ page }) => {
  await montar(page, { conSesion: true });
  const n = await misEstudios(page, () => ({ status: 200, body: { estudios: ESTUDIOS.slice(0, 1), nombre: 'Lucía' } }));
  await page.goto('/app?elegir=1');
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(n.pedidas).toBeGreaterThan(0);
});

test('desde la ficha de un estudio donde aún no está: entra a mirar en él (la ficha se crea al reservar)', async ({ page }) => {
  await montar(page, { conSesion: true });
  const n = await misEstudios(page, () => ({ status: 200, body: { estudios: ESTUDIOS.slice(0, 1), nombre: 'Lucía' } }));
  await page.goto('/app?estudio=estudio-brisa');
  await page.waitForURL(/\/portal\/estudio-brisa(\?|$)/, { timeout: 60_000 });
  expect(n.pedidas).toBeGreaterThan(0);
});

test('sin estudios y sin haber dicho cómo se llama: primero sus datos', async ({ page }) => {
  await montar(page, { conSesion: true });
  const n = await misEstudios(page, () => ({ status: 200, body: { estudios: [], nombre: null } }));
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/datos$/, { timeout: 60_000 });
  expect(n.pedidas).toBeGreaterThan(0);
});

test('el buscador: resultados con su ciudad que llevan a la ficha, y un fallo no se disfraza de «no hay»', async ({ page }) => {
  let falla = true;
  let pedidas = 0;
  await page.route('**/api/public/app/descubrir', (r) => {
    pedidas++;
    return r.fulfill(falla ? json({ error: 'x' }, 500) : json({ estudios: [{ slug: 'nucleo-reformer', nombre: 'Núcleo Reformer', ciudad: 'Madrid', provincia: '28', icono: ESTUDIOS[1].icono, color: null, foto: null, disciplinas: [], clases: [] }] }));
  });

  await page.goto('/app/buscar');
  const reintentar = page.getByRole('button', { name: /Reintentar|Volver a intentarlo|Intentar de nuevo/ });
  await expect(reintentar).toBeVisible({ timeout: 60_000 });
  expect(pedidas).toBeGreaterThan(0);
  await expect(page.getByText('No sale ningún estudio', { exact: false })).toHaveCount(0);

  falla = false;
  await reintentar.click();
  const resultado = page.locator('[data-resultado="nucleo-reformer"]');
  await expect(resultado).toBeVisible({ timeout: 30_000 });
  await expect(resultado).toContainText('Madrid');
  await expect(resultado).toHaveAttribute('href', '/app/buscar/nucleo-reformer');
});

test('el buscador: mientras el icono llega, o si no llega, se ve la inicial sobre el color de su tema — nunca un hueco vacío', async ({ page }) => {
  const est = (slug: string, nombre: string, icono: string, color: string | null) => ({ slug, nombre, ciudad: 'Madrid', provincia: '28', icono, color, foto: null, disciplinas: [], clases: [] });
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: [
    est('nucleo-reformer', 'Núcleo Reformer', '/icono-estudio?inicial=N&color=%23B4537E&size=192&e2e=lento', '#B4537E'),
    est('brisa', 'brisa pilates', '/icono-estudio?inicial=B&size=192&e2e=roto', null),
  ] })));
  // Uno que tarda (el PNG se genera en el servidor la primera vez) y otro que falla.
  const iconos: string[] = [];
  await page.route('**/icono-estudio?*', (r) => {
    const cual = new URL(r.request().url()).searchParams.get('e2e') ?? '';
    iconos.push(cual);
    return cual === 'roto' ? r.fulfill({ status: 500, body: '' }) : new Promise<void>(() => {});
  });

  await page.goto('/app/buscar');
  const lento = page.locator('[data-resultado="nucleo-reformer"] [data-avatar-estudio]');
  const roto = page.locator('[data-resultado="brisa"] [data-avatar-estudio]');
  await expect(lento).toHaveText('N', { timeout: 60_000 });
  await expect(lento).toHaveCSS('background-color', 'rgb(180, 83, 126)');
  await expect(lento).toHaveCSS('color', 'rgb(255, 255, 255)');
  // Sin color del tema, el oliva de marca, como el PNG; y la imagen rota se quita.
  await expect(roto).toHaveText('B');
  await expect(roto).toHaveCSS('background-color', 'rgb(52, 56, 37)');
  await expect(roto.locator('img')).toHaveCount(0);
  await expect(lento.locator('img')).toHaveCount(1);
  // Ha llegado a pedir los dos iconos: la inicial no está ahí por no haberlo intentado.
  await expect.poll(() => [...new Set(iconos)].sort()).toEqual(['lento', 'roto']);
  const lado = await lento.boundingBox();
  expect(Math.round(lado!.width)).toBe(44);
});

test('la búsqueda pública no busca con menos de 3 letras', async ({ request }) => {
  const res = await request.get('/api/public/app/estudios?q=ab');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ estudios: [] });
});

test('Google en la web: va a Google y vuelve a la misma entrada, con el estudio que traía', async ({ page }) => {
  await montar(page);
  const idas: string[] = [];
  await page.route('**/auth/v1/authorize*', (r) => { idas.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }); });

  await page.goto('/app?estudio=alba-pilates');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Continuar con Google' }).click();
  await expect.poll(() => idas.length, { timeout: 30_000 }).toBe(1);
  const ida = new URL(idas[0]);
  expect(ida.searchParams.get('provider')).toBe('google');
  expect(new URL(ida.searchParams.get('redirect_to') ?? '').pathname + new URL(ida.searchParams.get('redirect_to') ?? '').search).toBe('/app?estudio=alba-pilates');
});
