import { test, expect, type Page, type Route } from '@playwright/test';
import { montarPortal, SLUG, SOCIA } from './portal-mock';

// La verificación en dos pasos en la app de la alumna (4-oct-2026). Opcional:
// solo la sufre quien la activa en su perfil, y a quien no la tiene NO le puede
// costar ni una petición. Cada camino cuenta lo que pide de verdad: un test de
// «no ha pasado nada» sin contador puede ser verde por no haber intentado nada
// (ver e2e/socia-lista.ts).

// ⚠️ Sin service worker, como e2e/student-preguntas-alta.spec.ts: en el build
// de producción (el del CI) la app registra `/sw.js`, y en WebKit una página ya
// controlada por él manda sus `fetch` a través del worker, así que `page.route`
// no los ve y el envío y la comprobación del código llegaban al servidor de
// verdad. En `next dev` no hay worker. No cambia nada de lo que se prueba.
test.use({ serviceWorkers: 'block' });

/** Un JWT sin firmar con el nivel que se pida: supabase-js lo lee sin red. */
function tokenFalso(aal: 'aal1' | 'aal2'): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: 'auth-marta', aud: 'authenticated', role: 'authenticated', aal,
    session_id: '11111111-1111-4111-8111-111111111111', exp: 4102444800,
  })}.c2lnbmF0dXJh`;
}

const FACTOR = { id: 'fac-1', factor_type: 'totp', status: 'verified', friendly_name: 'Estudio', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };

/**
 * Sesión de la app con la verificación ACTIVADA y aún sin pasar. `enElMovil`:
 * si la sesión guardada lo sabe; `false` = la activó en otro dispositivo y solo
 * lo sabe el servidor (`/auth/v1/user`).
 */
async function sesionConVerificacion(page: Page, enElMovil = true, factor: typeof FACTOR = FACTOR) {
  // Otro origen con Authorization: WebKit hace preflight y exige las cabeceras
  // CORS (Chromium lo deja pasar sin ellas). Sin esto, en WebKit la lectura fallaba.
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
  };
  await page.route('**/auth/v1/user', (r) => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: cors })
    : r.fulfill({
      status: 200, contentType: 'application/json', headers: cors,
      body: JSON.stringify({ id: 'auth-marta', email: SOCIA.email, aud: 'authenticated', role: 'authenticated', factors: [factor] }),
    }));
  await page.addInitScript(([token, email, factores]) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer',
      expires_at: 4102444800, expires_in: 999999999,
      user: {
        id: 'auth-marta', email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
        factors: factores,
      },
    }));
  }, [tokenFalso('aal1'), SOCIA.email, enElMovil ? [factor] : []] as const);
}

/** Cuenta cada petición del segundo paso. `confiada` = lo que contesta el dispositivo recordado. */
async function contarSegundoPaso(page: Page, opciones: { confiadaTrasVerificar?: boolean; codigoBueno?: string } = {}) {
  const n = { usar: 0, enviar: 0, verificar: 0 };
  let verificada = false;
  await page.route('**/api/auth/dispositivo-confianza/usar', (r) => {
    n.usar++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ confiada: verificada && opciones.confiadaTrasVerificar !== false, nueva: false }) });
  });
  await page.route('**/api/auth/doble-factor-correo/enviar', (r) => {
    n.enviar++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviado: true }) });
  });
  await page.route('**/api/auth/doble-factor-correo/verificar', async (r) => {
    n.verificar++;
    const { codigo } = JSON.parse(r.request().postData() ?? '{}') as { codigo?: string };
    if (codigo === (opciones.codigoBueno ?? '123456')) {
      verificada = true;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'El código no es correcto. Te quedan 4 intentos.' }) });
  });
  return n;
}

test('sin la verificación activada: la app entra como siempre y no pide nada del segundo paso', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  const n = await contarSegundoPaso(page);
  let sesionPedida = 0;
  page.on('request', (req) => { if (req.url().includes('/api/public/session')) sesionPedida++; });

  await page.goto(`/portal/${SLUG}`);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/?$`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  // Andamiaje vivo: la app ha llegado a preguntar por la sesión…
  await expect.poll(() => sesionPedida).toBeGreaterThan(0);
  // …y del segundo paso, ni una petición.
  expect(n).toEqual({ usar: 0, enviar: 0, verificar: 0 });
});

/** El reto y la comprobación de la app de autenticación, y la renovación que le sigue. */
async function mockearApp(page: Page, codigoBueno = '123456') {
  const n = { verificar: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const sesion = {
    access_token: tokenFalso('aal2'), refresh_token: 'e2e-refresh-2', token_type: 'bearer', expires_in: 999999999, expires_at: 4102444800,
    user: { id: 'auth-marta', email: SOCIA.email, aud: 'authenticated', role: 'authenticated', factors: [FACTOR] },
  };
  const responder = (cuerpo: () => { status: number; body: unknown }) => (r: Route) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const x = cuerpo();
    return r.fulfill({ status: x.status, headers: cors, contentType: 'application/json', body: JSON.stringify(x.body) });
  };
  await page.route('**/auth/v1/factors/fac-1/challenge', responder(() => ({ status: 200, body: { id: 'reto-1', type: 'totp', expires_at: 4102444800 } })));
  await page.route('**/auth/v1/factors/fac-1/verify', (r) => {
    const { code } = JSON.parse(r.request().postData() ?? '{}') as { code?: string };
    return responder(() => {
      n.verificar++;
      return code === codigoBueno ? { status: 200, body: sesion } : { status: 422, body: { error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' } };
    })(r);
  });
  await page.route('**/auth/v1/token*', responder(() => ({ status: 200, body: sesion })));
  await page.route('**/api/auth/doble-factor-correo/reabrir', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  return n;
}

test('con la verificación activada: pide el código de la app, no manda correos y al volver a abrir no lo repite', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page);
  const n = await contarSegundoPaso(page);
  const app = await mockearApp(page);

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/acceso/dos-pasos\\?next=`), { timeout: 30_000 });
  await expect(page.getByText(/Abre tu app de autenticación/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil$`), { timeout: 30_000 });
  expect(app.verificar).toBe(1);
  // Ni se presentó el dispositivo recordado ni salió ningún correo.
  expect([n.usar, n.enviar]).toEqual([0, 0]);
});

test('un código equivocado de la app: lo dice, se queda en la pantalla y deja salir a otra cuenta', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page);
  await contarSegundoPaso(page);
  const app = await mockearApp(page);

  await page.goto(`/portal/${SLUG}/acceso/dos-pasos?next=/portal/${SLUG}/perfil`);
  await page.getByLabel('Código de 6 dígitos').fill('000000');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page.getByText(/Código incorrecto/)).toBeVisible({ timeout: 30_000 });
  expect(app.verificar).toBe(1);
  await expect(page).toHaveURL(/\/acceso\/dos-pasos/);
  await page.getByRole('button', { name: 'Usar otra cuenta' }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/acceso/login`), { timeout: 30_000 });
});

test('dispositivo ya recordado: con factor y aal1 pide el código de la app, sin presentar el dispositivo', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page);
  let usar = 0;
  await page.route('**/api/auth/dispositivo-confianza/usar', (r) => { usar++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"confiada":true,"nueva":false}' }); });

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/acceso/dos-pasos\\?next=`), { timeout: 30_000 });
  await expect(page.getByText(/Abre tu app de autenticación/)).toBeVisible({ timeout: 30_000 });
  expect(usar).toBe(0);
});

test('el enlace directo al segundo paso, sin factor de la cuenta, no pide nada', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page, true, { ...FACTOR, friendly_name: 'Tentare Internal' });
  const n = await contarSegundoPaso(page);

  await page.goto(`/portal/${SLUG}/acceso/dos-pasos?next=/portal/${SLUG}/perfil`);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil$`), { timeout: 30_000 });
  expect(n).toEqual({ usar: 0, enviar: 0, verificar: 0 });
});

test('sin la app a mano: el correo sigue valiendo, avisando de lo que implica', async ({ page }) => {
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page);
  const n = await contarSegundoPaso(page);

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page.getByText(/Abre tu app de autenticación/)).toBeVisible({ timeout: 30_000 });
  expect(n.enviar).toBe(0);
  await page.getByRole('button', { name: 'Prefiero recibirlo por correo' }).click();
  await expect(page.getByText(/Te hemos enviado un código de 6 dígitos/)).toBeVisible();
  await expect(page.getByTestId('aviso-correo')).toBeVisible();
  await expect.poll(() => n.enviar).toBe(1);
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil$`), { timeout: 30_000 });
  expect(n.verificar).toBe(1);
});

test('si el servidor dice que falta el paso aunque el móvil crea que no, la app manda a verificar', async ({ page }) => {
  // Sesión sin factor en el dispositivo (p. ej. la activó en otro móvil): solo el
  // servidor lo sabe, y contesta `doble_factor_requerido` en vez de un 401 a secas.
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page, false);
  let respuestas = 0;
  await page.route('**/api/public/session**', (r) => {
    respuestas++;
    return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Falta el segundo paso', codigo: 'doble_factor_requerido' }) });
  });
  const n = await contarSegundoPaso(page);

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/acceso/dos-pasos`), { timeout: 30_000 });
  expect(respuestas).toBeGreaterThan(0);
  // Y se queda pidiendo el código (con los factores del servidor), sin rebotar a la app.
  await expect(page.getByText(/Abre tu app de autenticación/)).toBeVisible({ timeout: 30_000 });
  expect(n.enviar).toBe(0);
});

test('con solo el factor de la zona interna de Tentare, la app no pide el código', async ({ page }) => {
  // 5-oct-2026: el factor que /interno obliga a crear ('Tentare Internal') solo
  // cuenta allí. Antes encendía el código también en la app del estudio.
  await montarPortal(page, { conSesion: true });
  await sesionConVerificacion(page, true, { ...FACTOR, friendly_name: 'Tentare Internal' });
  const n = await contarSegundoPaso(page);
  let sesionPedida = 0;
  page.on('request', (req) => { if (req.url().includes('/api/public/session')) sesionPedida++; });

  await page.goto(`/portal/${SLUG}/perfil`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => sesionPedida).toBeGreaterThan(0);
  await expect(page).toHaveURL(new RegExp(`/portal/${SLUG}/perfil$`));
  expect(n).toEqual({ usar: 0, enviar: 0, verificar: 0 });
});
