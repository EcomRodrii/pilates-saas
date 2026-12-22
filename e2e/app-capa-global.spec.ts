import { test, expect, type Page } from '@playwright/test';
import { tokenDeSesion } from './enlace-de-correo';

// El camino nuevo de la app Tentare (puerta, Inicio, Buscar, ficha y Cuenta). Se enciende en el
// móvil con `/app?nueva=1`; aquí, con la marca que eso deja guardada.
// Con CAPTURAS=<carpeta> guarda además las pantallas. Datos inventados.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const estudio = (slug: string, nombre: string, color: string) =>
  ({ slug, nombre, como: 'alumna', ciudad: 'Madrid', color, icono: `/icono-estudio?inicial=${nombre[0]}&color=${encodeURIComponent(color)}&size=192` });
const enDias = (d: number) => { const t = new Date(Date.now() + d * 86_400_000); t.setUTCHours(17, 0, 0, 0); return t.toISOString(); };


const DATOS = {
  nombre: 'Lucía',
  estudios: [estudio('alba-pilates', 'Alba', '#3d4a36'), estudio('nucleo-reformer', 'Núcleo', '#7a4b3a')],
  propias: [{ slug: 'estudio-propio', nombre: 'Sala Lucía', ciudad: 'Madrid', icono: '/icono-estudio?inicial=S&color=%232f3f55&size=192' }],
  proximas: [
    { slug: 'alba-pilates', inicio: enDias(2), clase: 'Reformer', instructora: 'Marta' },
    { slug: 'nucleo-reformer', inicio: enDias(4), clase: 'Mat Pilates', instructora: null },
  ],
};

async function montar(page: Page, responder: () => { status: number; body: unknown }, metadatos: Record<string, unknown> = { datos_app: true }) {
  const usuario = { ...USUARIO, user_metadata: metadatos };
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(usuario)));
  await page.addInitScript(([token, usuario]) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario,
    }));
  }, [tokenDeSesion('auth-lucia'), usuario] as const);
  const n = { pedidas: 0 };
  await page.route('**/api/app/mis-estudios*', (r) => { n.pedidas++; const x = responder(); return r.fulfill(json(x.body, x.status)); });
  return n;
}

const captura = (page: Page, nombre: string) =>
  process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` }) : Promise.resolve();

test('con varios estudios, /app lleva a Inicio: sus estudios, sus clases y Cuenta', async ({ page }) => {
  const n = await montar(page, () => ({ status: 200, body: DATOS }));
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  await expect(page.locator('[data-estudio]')).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator('[data-proxima]')).toHaveCount(2);
  await expect(page.locator('[data-proxima]').first()).toContainText('Reformer');
  await expect(page.locator('[data-proxima]').first()).toHaveAttribute('href', '/portal/alba-pilates/mis-reservas');
  await expect(page.locator('[data-propio]')).toContainText('Sala Lucía');
  await captura(page, 'inicio');

  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Cuenta', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('lucia@example.com')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Administrar mi estudio' })).toBeVisible();
  // Borrar la cuenta sigue a mano (lo exige Apple) y no se puede sin escribir la palabra.
  await page.getByRole('link', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeDisabled();
  await captura(page, 'cuenta');
  expect(n.pedidas).toBeGreaterThan(0);
});

test('con un solo estudio y sin administrar ninguno, entra directa como siempre', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: { ...DATOS, estudios: [DATOS.estudios[0]], propias: [] } }));
  await page.goto('/app');
  await expect(page).toHaveURL(/\/portal\/alba-pilates/, { timeout: 60_000 });
});

test('sin estudios ni clases: lo dice en una línea y ofrece buscar', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: { nombre: null, estudios: [], propias: [], proximas: [] } }));
  await page.goto('/app/inicio');
  await expect(page.getByText('Tu próximo espacio de bienestar está por descubrir.', { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Buscar' }).first()).toHaveAttribute('href', '/app/buscar');
  await captura(page, 'sin-estudios');
});

test('si el servidor falla, no se queda cargando ni enseña nada inventado', async ({ page }) => {
  let falla = true;
  const n = await montar(page, () => (falla ? { status: 500, body: { error: 'x' } } : { status: 200, body: DATOS }));
  await page.goto('/app/inicio');
  await expect(page.locator('.gl [role="alert"]')).toContainText('No hemos podido cargarlo', { timeout: 60_000 });
  await expect(page.locator('[data-estudio]')).toHaveCount(0);
  falla = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.locator('[data-estudio]')).toHaveCount(2, { timeout: 60_000 });
  expect(n.pedidas).toBeGreaterThan(1);
});

const CLASE = (id: string, dias: number, libres: number) => ({
  id, inicio: enDias(dias), fin: enDias(dias), nombre: 'Reformer', foto: null, nivel: null, descripcion: null,
  instructora: 'Marta', instructoraFoto: null, sala: null, aforo: 8, libres, precio: null, abreEl: null,
});
const icono = (n: string, c: string) => `/icono-estudio?inicial=${n}&color=${encodeURIComponent(c)}&size=192`;
const ESTUDIOS = [
  { slug: 'alba-pilates', nombre: 'Alba Pilates', ciudad: 'Madrid', provincia: '28', color: '#3d4a36', icono: icono('A', '#3d4a36'), foto: null, disciplinas: [], clases: [{ id: 'ses-1', inicio: enDias(1), nombre: 'Reformer', disciplina: 'reformer', libres: 3 }] },
  { slug: 'nucleo-reformer', nombre: 'Núcleo Reformer', ciudad: 'Bilbao', provincia: '48', color: '#7a4b3a', icono: icono('N', '#7a4b3a'), foto: null, disciplinas: [], clases: [] },
];

test('sin cuenta: desde la bienvenida a buscar, la ficha y la clase', async ({ page }) => {
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: ESTUDIOS })));
  await page.route('**/api/public/app/descubrir/alba-pilates', (r) => r.fulfill(json({
    estudio: { slug: 'alba-pilates', nombre: 'Alba Pilates', direccion: 'Calle Mayor 1', descripcion: null, ciudad: 'Madrid', color: '#3d4a36', icono: icono('A', '#3d4a36'), foto: null },
    clases: [CLASE('ses-1', 1, 3), CLASE('ses-2', 2, 0)],
  })));
  await page.goto('/app');
  await expect(page.getByTestId('bienvenida')).toBeVisible({ timeout: 60_000 });
  await captura(page, 'bienvenida');
  await page.getByRole('link', { name: 'Ver estudios sin cuenta' }).click();
  await expect(page.locator('[data-resultado]')).toHaveCount(2, { timeout: 60_000 });
  await captura(page, 'buscar');
  await page.getByLabel('Estudio o ciudad').fill('madrid');
  await expect(page.locator('[data-resultado]')).toHaveCount(1);

  await page.locator('[data-resultado="alba-pilates"]').click();
  await expect(page.getByRole('heading', { name: 'Alba Pilates' })).toBeVisible({ timeout: 60_000 });
  // Un día cada vez.
  await expect(page.locator('[data-dia]')).toHaveCount(2);
  await expect(page.locator('[data-clase]')).toHaveCount(1);
  await expect(page.locator('[data-clase="ses-1"]')).toHaveAttribute('href', '/portal/alba-pilates/reservar/ses-1');
  await expect(page.locator('[data-clase="ses-1"]')).toContainText('Reservar');
  await captura(page, 'ficha');
  await page.locator('[data-dia]').nth(1).click();
  await expect(page.locator('[data-clase="ses-2"]')).toContainText('Completa');
});

/** Abre la entrada sin sesión, con gotrue y el código de mentira. */
async function sinSesion(page: Page) {
  const n = { alta: [] as Record<string, unknown>[], clave: 0, otp: [] as Record<string, unknown>[], codigos: [] as string[], nuevaClave: [] as string[] };
  const usuario = { ...USUARIO, identities: [{ id: '1' }] };
  const cors = (body: unknown, status = 200) => json(body, status);
  const opciones = (r: import('@playwright/test').Route) => r.request().method() === 'OPTIONS';
  await page.route('**/auth/v1/signup*', (r) => {
    if (opciones(r)) return r.fulfill({ status: 204, headers: CORS });
    n.alta.push(r.request().postDataJSON()); return r.fulfill(cors(usuario));
  });
  await page.route('**/auth/v1/otp*', (r) => {
    if (opciones(r)) return r.fulfill({ status: 204, headers: CORS });
    n.otp.push(r.request().postDataJSON()); return r.fulfill(cors({}));
  });
  await page.route('**/auth/v1/token*', (r) => {
    if (opciones(r)) return r.fulfill({ status: 204, headers: CORS });
    n.clave++; return r.fulfill(cors({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400));
  });
  await page.route('**/auth/v1/user*', (r) => {
    if (opciones(r)) return r.fulfill({ status: 204, headers: CORS });
    if (r.request().method() === 'PUT') n.nuevaClave.push((r.request().postDataJSON() as { password: string }).password);
    return r.fulfill(cors(usuario));
  });
  await page.route('**/api/app/cuenta-revision', (r) => r.fulfill(cors({ contrasena: false })));
  await page.route('**/api/auth/otp/verificar', (r) => {
    n.codigos.push((r.request().postDataJSON() as { token: string }).token);
    return r.fulfill(cors({ ok: true, session: { access_token: tokenDeSesion('auth-lucia'), refresh_token: 'e2e-refresh' } }));
  });
  await page.route('**/api/app/mis-estudios*', (r) => r.fulfill(cors(DATOS)));
  await page.goto('/app');
  await expect(page.getByTestId('bienvenida')).toBeVisible({ timeout: 60_000 });
  return n;
}

test('crear cuenta: valida, verifica el email con el código y entra', async ({ page }) => {
  const n = await sinSesion(page);
  await page.getByRole('button', { name: 'Registrarse' }).click();
  await page.getByLabel('Email').fill('lucia@example.com');
  await captura(page, 'crear');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.locator('.acc-error')).toContainText('Marca que aceptas');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('Contraseña', { exact: true }).fill('sololetras');
  await page.getByRole('button', { name: 'Registrarse', exact: true }).click();
  await expect(page.locator('.acc-error')).toContainText('una letra y un número');
  expect(n.alta).toHaveLength(0);
  await page.getByLabel('Contraseña', { exact: true }).fill('clave1234');
  await page.getByRole('button', { name: 'Registrarse', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Verifica tu email' })).toBeVisible();
  expect(n.alta).toHaveLength(1);
  expect(n.alta[0]).toMatchObject({ email: 'lucia@example.com' });
  await expect(page.getByRole('button', { name: 'Verificar email' })).toBeDisabled();
  await captura(page, 'verifica');
  await page.getByTestId('codigo-correo').fill('482913');
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(n.codigos).toEqual(['482913']);
});

test('iniciar sesión con la contraseña mal lo dice y no entra', async ({ page }) => {
  const n = await sinSesion(page);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await captura(page, 'entrar');
  await page.getByLabel('Email').fill('lucia@example.com');
  await page.getByLabel('Contraseña', { exact: true }).fill('equivocada1');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.locator('.acc-error')).toBeVisible();
  expect(n.clave).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/app$/);
});

test('contraseña olvidada: código, contraseña nueva y entra', async ({ page }) => {
  const n = await sinSesion(page);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByLabel('Email').fill('lucia@example.com');
  await page.getByRole('button', { name: '¿Has olvidado la contraseña?' }).click();
  await page.getByTestId('codigo-correo').fill('482913');
  // La sesión ya está abierta, pero no la saca de aquí hasta elegirla.
  await expect(page.getByRole('heading', { name: 'Nueva contraseña' })).toBeVisible();
  // Entrar sin contraseña no crea cuentas.
  expect(n.otp[0]).toMatchObject({ create_user: false });
  await page.getByLabel('Contraseña nueva').fill('otraclave9');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(n.nuevaClave).toEqual(['otraclave9']);
});

const NINGUNO = { nombre: null, estudios: [], propias: [], proximas: [] };

test('sin ningún estudio ofrece tres caminos; con uno que no existe lo dice, con el bueno entra en ese estudio', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: NINGUNO }));
  const pedidos: string[] = [];
  await page.route('**/api/public/app/codigo*', (r) => {
    const c = new URL(r.request().url()).searchParams.get('c')!;
    pedidos.push(c);
    return r.fulfill(c === 'ABC234'
      ? json({ estudio: { slug: 'alba-pilates', nombre: 'Alba Pilates', ciudad: 'Madrid', icono: '' } })
      : json({ error: 'Ese código no es de ningún estudio.' }, 404));
  });
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/codigo$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: '¿Por dónde empezamos?' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Soy un centro/ })).toHaveAttribute('href', '/app/gestion');
  await captura(page, 'tres-caminos');
  await page.getByRole('button', { name: /Unirme a mi estudio/ }).click();
  await expect(page.getByRole('button', { name: 'Escanear su QR' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await captura(page, 'codigo');
  await page.getByLabel('Código de tu estudio').fill('zzz999');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.locator('.gl-fallo')).toContainText('no es de ningún estudio');
  await page.getByLabel('Código de tu estudio').fill('abc-234');
  await page.getByRole('button', { name: 'Continuar' }).click();
  // Aún no es suyo: entra a mirarlo, sin formulario (la ficha se crea al reservar). Lo que pida
  // el estudio después (acceso, en este mock sin sesión del portal) ya es cosa suya.
  await expect(page).toHaveURL(/\/portal\/alba-pilates(?!\/acceso\/registro)/, { timeout: 60_000 });
  expect(pedidos).toEqual(['ZZZ999', 'ABC234']);
});

test('quien viene de la antigua entrada de un estudio y no es suyo va a su ficha, donde puede darse de alta', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: NINGUNO }));
  await page.goto('/app?estudio=alba-pilates&desde=acceso');
  await expect(page).toHaveURL(/\/app\/buscar\/alba-pilates$/, { timeout: 60_000 });
});

test('una cuenta nueva dice su nombre antes, y el móvil es opcional', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: NINGUNO }), {});
  const guardado: Record<string, unknown>[] = [];
  await page.route('**/auth/v1/user*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (r.request().method() === 'PUT') guardado.push((r.request().postDataJSON() as { data: Record<string, unknown> }).data);
    return r.fulfill(json({ ...USUARIO, user_metadata: guardado[0] ?? {} }));
  });
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/datos$/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.locator('.gl-fallo')).toContainText('Escribe tu nombre');
  expect(guardado).toHaveLength(0);
  await page.getByLabel('Nombre').fill('Lucía Pérez');
  await captura(page, 'datos');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/app\/codigo$/, { timeout: 60_000 });
  expect(guardado[0]).toMatchObject({ nombre: 'Lucía Pérez', telefono: null, datos_app: true });
});

test('Información personal: ve y edita apellidos y foto de su ficha, por las rutas del cliente', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }), { datos_app: true, nombre: 'Lucía' });
  await page.route('**/api/app/mis-fichas', (r) => r.fulfill(json({ fichas: [
    { studioId: 'st-alba', slug: 'alba-pilates', estudio: 'Alba', apellidos: 'Pérez', foto: null },
  ] })));
  const escrito: Record<string, unknown>[] = [];
  let falla = true;
  await page.route('**/api/public/socio', (r) => {
    escrito.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(falla ? json({ error: 'Revisa tus apellidos.' }, 400) : json({ ok: true }));
  });
  const fotos: string[] = [];
  await page.route('**/api/public/foto-perfil*', (r) => {
    fotos.push(`${r.request().method()} ${new URL(r.request().url()).search}`);
    return r.fulfill(json(r.request().method() === 'DELETE' ? { ok: true } : { url: 'https://cdn.example/nueva.png' }));
  });
  await page.route('**/cdn.example/**', (r) => r.fulfill({ status: 404, body: '' }));

  await page.goto('/app/cuenta/datos');
  const apellidos = page.getByLabel('Apellidos');
  await expect(apellidos).toHaveValue('Pérez', { timeout: 60_000 });
  const guardar = page.getByRole('button', { name: 'Guardar cambios' });
  await expect(guardar).toBeDisabled();

  // Si el servidor dice que no, se ve su motivo y se puede reintentar.
  await apellidos.fill('Pérez Gil');
  await guardar.click();
  await expect(page.getByText('Revisa tus apellidos.')).toBeVisible();
  await expect(guardar).toBeEnabled();
  falla = false;
  await guardar.click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  // Sin id de socia: de quién es la ficha lo decide el token.
  expect(escrito[1]).toEqual({ accion: 'actualizar', studioId: 'st-alba', cambios: { apellidos: 'Pérez Gil' } });

  await expect(page.getByRole('button', { name: 'Quitar la foto' })).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await expect(page.getByText('Foto guardada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar tu foto' })).toHaveAttribute('style', /cdn\.example\/nueva\.png/);
  await captura(page, 'info-personal-foto');
  await page.getByRole('button', { name: 'Quitar la foto' }).click();
  await expect(page.getByText('Foto quitada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Añadir una foto' })).toBeVisible();
  expect(fotos).toEqual(['POST ?studioId=st-alba', 'DELETE ?studioId=st-alba']);
});

test('Información personal con dos estudios: una foto y unos apellidos, guardados en los dos', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }), { datos_app: true, nombre: 'Lucía' });
  await page.route('**/api/app/mis-fichas', (r) => r.fulfill(json({ fichas: [
    { studioId: 'st-alba', slug: 'alba-pilates', estudio: 'Alba', apellidos: '', foto: null },
    { studioId: 'st-ritmo', slug: 'ritmo', estudio: 'Ritmo', apellidos: 'Pérez', foto: null },
  ] })));
  const escrito: Record<string, unknown>[] = [];
  await page.route('**/api/public/socio', (r) => { escrito.push(r.request().postDataJSON() as Record<string, unknown>); return r.fulfill(json({ ok: true })); });
  const fotos: string[] = [];
  await page.route('**/api/public/foto-perfil*', (r) => {
    fotos.push(`${r.request().method()} ${new URL(r.request().url()).search}`);
    return r.fulfill(json({ url: 'https://cdn.example/nueva.png' }));
  });
  await page.route('**/cdn.example/**', (r) => r.fulfill({ status: 404, body: '' }));

  await page.goto('/app/cuenta/datos');
  // Un solo campo y una sola foto, no uno por estudio.
  await expect(page.getByLabel('Apellidos')).toHaveValue('Pérez', { timeout: 60_000 });
  await expect(page.getByText(/Apellidos en/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Añadir una foto' })).toHaveCount(1);
  await captura(page, 'info-personal-dos-estudios');

  await page.getByLabel('Apellidos').fill('Pérez Gil');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  expect(escrito.map((e) => e.studioId).sort()).toEqual(['st-alba', 'st-ritmo']);

  await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await expect(page.getByText('Foto guardada')).toBeVisible();
  expect(fotos).toEqual(['POST ?studioId=st-alba', 'POST ?studioId=st-ritmo']);
});

test('Información personal: edita nombre y teléfono, el email va aparte y guardar espera a un cambio', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }), { datos_app: true, nombre: 'Lucía', telefono: '600111222' });
  const guardado: Record<string, unknown>[] = [];
  await page.route('**/auth/v1/user*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (r.request().method() === 'PUT') guardado.push((r.request().postDataJSON() as { data: Record<string, unknown> }).data);
    return r.fulfill(json({ ...USUARIO, user_metadata: { datos_app: true, ...(guardado[0] ?? { nombre: 'Lucía', telefono: '600111222' }) } }));
  });
  await page.goto('/app/cuenta');
  await page.getByRole('link', { name: 'Información personal' }).click();
  await expect(page).toHaveURL(/\/app\/cuenta\/datos$/, { timeout: 60_000 });
  const guardar = page.getByRole('button', { name: 'Guardar cambios' });
  await expect(page.getByLabel('Nombre')).toHaveValue('Lucía', { timeout: 60_000 });
  // El email no se edita aquí: tiene su pantalla, con código (ver «Email: el nuevo y un código a cada buzón»).
  await expect(page.getByRole('link', { name: /Email/ })).toHaveAttribute('href', '/app/cuenta/email');
  await expect(guardar).toBeDisabled();
  await page.getByLabel('Nombre').fill('Lucía Pérez');
  await captura(page, 'info-personal');
  await expect(guardar).toBeEnabled();
  await guardar.click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  expect(guardado[0]).toMatchObject({ nombre: 'Lucía Pérez', full_name: 'Lucía Pérez', telefono: '600111222' });
  expect(guardado[0]).not.toHaveProperty('datos_app');
  await expect(guardar).toBeDisabled();
});

test('Contraseña: código al email de la cuenta y la nueva; lo comprueba el servidor', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }), { datos_app: true, nombre: 'Lucía' });
  const pedidos: unknown[] = [];
  const cambios: Record<string, unknown>[] = [];
  await page.route('**/api/app/cuenta/codigo', (r) => { pedidos.push(r.request().postDataJSON()); return r.fulfill(json({ enviado: true, a: ['lu•••@example.com'] })); });
  await page.route('**/api/app/cuenta/contrasena', (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    cambios.push(body);
    return body.codigo === '123456'
      ? r.fulfill(json({ ok: true }))
      : r.fulfill(json({ error: 'El código no es correcto.', campo: 'codigo', resultado: 'incorrecto' }, 400));
  });
  await page.goto('/app/cuenta/datos');
  await page.getByRole('link', { name: /^Contraseña/ }).click();
  await expect(page).toHaveURL(/\/app\/cuenta\/contrasena$/, { timeout: 60_000 });
  await expect(page.getByText('te enviaremos un código a')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByTestId('codigo-contrasena')).toBeVisible();
  expect(pedidos).toEqual([{ proposito: 'contrasena' }]);
  await expect(page.getByRole('button', { name: /Reenviar código en \d+ s/ })).toBeDisabled();

  await page.getByTestId('codigo-contrasena').fill('000000');
  await page.getByLabel('Nueva contraseña').fill('corta');
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByText('La contraseña necesita 8 caracteres, con una letra y un número.')).toBeVisible();
  expect(cambios, 'una contraseña que no vale no llega al servidor').toHaveLength(0);
  await page.getByLabel('Nueva contraseña').fill('Contrasena1');
  await page.getByRole('button', { name: 'Ver contraseña' }).click();
  await expect(page.getByLabel('Nueva contraseña')).toHaveValue('Contrasena1');
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByText('El código no es correcto.')).toBeVisible();
  await page.getByTestId('codigo-contrasena').fill('123456');
  await captura(page, 'cambiar-contrasena');
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  // El aro del alta: se cierra en verde con el tic y vuelve sola a Información personal.
  await expect(page.getByRole('status').filter({ hasText: 'Contraseña cambiada' })).toBeVisible();
  await expect(page.locator('.gl-aro[data-hecho]')).toBeVisible();
  expect(cambios.at(-1)).toEqual({ codigo: '123456', contrasena: 'Contrasena1' });
  await page.waitForTimeout(900); // que el tic termine de dibujarse antes de la foto
  await captura(page, 'contrasena-cambiada');
  await expect(page).toHaveURL(/\/app\/cuenta\/datos$/);
});

test('Email: el nuevo y un código a cada buzón; el cambio lo hace el servidor', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }), { datos_app: true, nombre: 'Lucía' });
  const pedidos: unknown[] = [];
  const cambios: Record<string, unknown>[] = [];
  await page.route('**/api/app/cuenta/codigo', (r) => {
    pedidos.push(r.request().postDataJSON());
    return r.fulfill(json({ enviado: true, a: ['lu•••@example.com', 'nu•••@example.com'] }));
  });
  await page.route('**/api/app/cuenta/email', (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    cambios.push(body);
    if (body.codigoNuevo === undefined) return r.fulfill(json({ ok: true }));
    return body.codigo === '111111' && body.codigoNuevo === '222222'
      ? r.fulfill(json({ ok: true, email: 'nueva@example.com' }))
      : r.fulfill(json({ error: 'El código no es correcto.', resultado: 'incorrecto' }, 400));
  });
  await page.route('**/auth/v1/token*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    return r.fulfill(json({ access_token: 'x', refresh_token: 'y', expires_in: 3600, token_type: 'bearer', user: { ...USUARIO, email: 'nueva@example.com' } }));
  });
  await page.goto('/app/cuenta/datos');
  await expect(page.getByRole('link', { name: /Email/ })).toContainText('lucia@example.com', { timeout: 60_000 });
  await captura(page, 'info-personal-acceso');
  await page.getByRole('link', { name: /Email/ }).click();
  await expect(page).toHaveURL(/\/app\/cuenta\/email$/);
  await page.getByLabel('Email nuevo').fill('lucia@example.com');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('Ese ya es tu email.')).toBeVisible();
  await page.getByLabel('Email nuevo').fill('  Nueva@Example.com ');
  await captura(page, 'cambiar-email');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByTestId('codigo-email-actual')).toBeVisible();
  await expect(page.getByTestId('codigo-email-nuevo')).toHaveCount(0);
  expect(pedidos).toEqual([{ proposito: 'email', email: 'nueva@example.com' }]);
  await expect(page.getByText(/Paso 1 de 2.*lucia@example\.com/)).toBeVisible();

  await page.getByTestId('codigo-email-actual').fill('111111');
  await page.getByRole('button', { name: 'Confirmar código' }).click();
  await expect(page.getByText(/Paso 2 de 2.*nueva@example\.com/)).toBeVisible();
  await page.getByTestId('codigo-email-nuevo').fill('999999');
  await page.getByRole('button', { name: 'Cambiar email' }).click();
  await expect(page.getByText('El código no es correcto.')).toBeVisible();
  await page.getByTestId('codigo-email-nuevo').fill('222222');
  await captura(page, 'cambiar-email-codigos');
  await page.getByRole('button', { name: 'Cambiar email' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Desde ahora entras con nueva@example.com' })).toBeVisible();
  await expect(page.locator('.gl-aro[data-hecho]')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/cuenta\/datos$/);
  expect(cambios.at(-1)).toEqual({ codigo: '111111', codigoNuevo: '222222' });
});

test('Buscar: el estudio que paga Tentare sale primero y con «Recomendado»', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: NINGUNO }));
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: [
    ESTUDIOS[0], { ...ESTUDIOS[1], recomendado: true, foto: '/landing/fotos/sala-pilates-espejos-arco-anoche-1120.webp' },
  ] })));
  await page.goto('/app/buscar');
  await expect(page.locator('[data-resultado]').first()).toHaveAttribute('data-resultado', 'nucleo-reformer', { timeout: 60_000 });
  await expect(page.locator('[data-recomendado]')).toHaveCount(1);
  await expect(page.locator('[data-recomendado]')).toHaveText('Recomendado');
  await captura(page, 'buscar-recomendado');
});

test('«Buscar cerca de mí» va a los estudios y no vuelve a preguntar', async ({ page }) => {
  const n = await montar(page, () => ({ status: 200, body: NINGUNO }));
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: ESTUDIOS })));
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/codigo$/, { timeout: 60_000 });
  await page.getByRole('button', { name: /Buscar cerca de mí/ }).click();
  await expect(page.locator('[data-resultado]')).toHaveCount(2, { timeout: 60_000 });
  // Se puede seguir sin dar la ubicación, y continuar sin elegir ninguno.
  await captura(page, 'ubicacion');
  await page.getByRole('button', { name: 'Más tarde' }).click();
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible();
  await captura(page, 'elegir');
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/buscar$/, { timeout: 60_000 });
  expect(n.pedidas).toBeGreaterThan(1);
});

// Con NEXT_PUBLIC_MAPKIT_TOKEN en el arranque. El MapKit es de mentira: comprueba lo que le pedimos, no cómo se ve.
test('mapa: un pin por estudio situado, tocarlo lo enseña y «Cerca de mí» ordena', async ({ page, context }) => {
  test.skip(!process.env.NEXT_PUBLIC_MAPKIT_TOKEN, 'sin token de mapa');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 43.263, longitude: -2.935 });
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({
    estudios: ESTUDIOS.map((e, i) => (i === 0 ? { ...e, lat: 40.4168, lng: -3.7038 } : { ...e, direccion: 'Gran Vía 1' })),
  })));
  await page.route('https://cdn.apple-mapkit.com/**', (r) => r.fulfill({
    contentType: 'application/javascript', headers: CORS,
    body: `
      const escuchas = {}; let anotaciones = [];
      window.mapkit = {
        Map: class { constructor(el) { this.el = el; } get annotations() { return anotaciones; }
          addAnnotations(a) { anotaciones = a; this.el.innerHTML = ''; a.forEach((x) => { const b = document.createElement('button'); b.textContent = x.title; b.dataset.pin = x.data.slug; b.onclick = () => escuchas.select({ annotation: x }); this.el.appendChild(b); }); }
          removeAnnotations() { anotaciones = []; } showItems() {} addEventListener(t, f) { escuchas[t] = f; } destroy() {} },
        Coordinate: class { constructor(a, b) { this.latitude = a; this.longitude = b; } },
        MarkerAnnotation: class { constructor(c, o) { Object.assign(this, o); } },
        Padding: class {},
        Geocoder: class { lookup(s, cb) { cb(null, { results: [{ coordinate: { latitude: 43.26, longitude: -2.93 } }] }); } },
      };
      window.tentareMapKit();`,
  }));
  await page.goto('/app/buscar');
  await expect(page.locator('[data-pin]')).toHaveCount(2, { timeout: 60_000 });
  await page.locator('[data-pin="nucleo-reformer"]').click();
  await expect(page.locator('[data-elegido="nucleo-reformer"]')).toContainText('Gran Vía 1');
  await page.getByRole('button', { name: 'Cerca de mí' }).click();
  await expect(page.locator('li [data-resultado]').first()).toHaveAttribute('data-resultado', 'nucleo-reformer');
  await expect(page.locator('li [data-resultado]').first()).toContainText('m');
});

test('Inicio enseña las novedades y desde la ficha se sigue, solo si el servidor dice que sí', async ({ page }) => {
  const novedad = {
    id: 'post-1', slug: 'alba-pilates', estudio: 'Alba', color: '#3d4a36', icono: '/icono-estudio?inicial=A&color=%233d4a36&size=192',
    texto: 'Abrimos un grupo de reformer los sábados por la mañana.', imagen: '/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp',
    fecha: enDias(-1), evento: null,
  };
  await montar(page, () => ({ status: 200, body: { ...DATOS, propias: [], novedades: [novedad] } }), { datos_app: true, full_name: 'Lucía Prueba' });
  // Seguir es además darse de alta: su catálogo (para las condiciones) y el alta, simulados.
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json({ studio: { id: 'studio-alba', nombre: 'Alba', politicaPrivacidad: 'Privacidad de prueba.', terminosServicio: 'Condiciones de prueba.' } })));
  const altas: Record<string, unknown>[] = [];
  await page.route('**/api/public/socio', (r) => { altas.push(r.request().postDataJSON()); return r.fulfill(json({ ok: true })); });
  let falla = true;
  const escrituras: string[] = [];
  await page.route(/\/api\/app\/seguir/, (r) => {
    const m = r.request().method();
    if (m === 'GET') return r.fulfill(json({ slugs: [], seguidores: 127 }));
    escrituras.push(m);
    return r.fulfill(falla ? json({ error: 'no' }, 500) : json({ siguiendo: true, seguidores: 128 }));
  });
  await page.route('**/api/public/app/descubrir/alba-pilates', (r) => r.fulfill(json({
    estudio: { slug: 'alba-pilates', nombre: 'Alba', direccion: 'Calle de la Prueba 1', descripcion: 'Reformer y suelo en grupos pequeños.', ciudad: 'Madrid', color: '#3d4a36', icono: novedad.icono, foto: novedad.imagen },
    clases: [], novedades: [novedad],
  })));
  await page.goto('/app/feed');
  await expect(page.locator('[data-novedad]')).toContainText('grupo de reformer', { timeout: 60_000 });
  await page.locator('[data-novedad]').scrollIntoViewIfNeeded();
  await captura(page, 'feed');

  await page.locator('[data-novedad] a').click();
  // El botón y el aviso dicen ANTES de pulsar que seguir es también darse de alta y compartir sus datos.
  const seguir = page.getByRole('button', { name: 'Seguir y darme de alta' });
  await expect(page.getByText('te das de alta como cliente: Alba recibirá tu nombre, tu correo')).toBeVisible({ timeout: 60_000 });
  expect(altas).toEqual([]);
  await seguir.click({ timeout: 60_000 });
  // Falla el SEGUNDO paso: la ficha ya está creada, y se dice.
  await expect(page.getByText('Ya estás de alta, pero no se ha podido seguir. Vuelve a pulsar.')).toBeVisible();
  expect(altas).toHaveLength(1);
  await expect(seguir).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('127 seguidores')).toBeVisible();
  falla = false;
  await seguir.click();
  await expect(page.getByText('128 seguidores')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Siguiendo' })).toHaveAttribute('aria-pressed', 'true');
  expect(escrituras).toEqual(['PUT', 'PUT']);
  // El reintento vuelve a pedir el alta; que no salga otra ficha lo cubre lib/student/unirse-sin-duplicar.test.ts.
  expect(altas).toHaveLength(2);
  expect(altas[1]).toMatchObject({ accion: 'registrar', studioId: 'studio-alba', nombre: 'Lucía Prueba' });
  await expect(page.getByText('recibirá tu nombre, tu correo')).toBeHidden();
  await captura(page, 'ficha-siguiendo');
});

test('un solo buscador: con el diseño nuevo, «Descubrir» lleva a «Buscar»', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }));
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: ESTUDIOS })));
  await page.goto('/app/descubrir');
  await expect(page).toHaveURL(/\/app\/buscar$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Buscar' })).toBeVisible({ timeout: 60_000 });
});

test('cuatro pestañas: Feed y Bandeja llevan a lo de sus estudios', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: DATOS }));
  await page.goto('/app/inicio');
  const barra = page.getByRole('navigation', { name: 'Principal' });
  await expect(barra.getByRole('link')).toHaveText(['Buscar', 'Inicio', 'Feed', 'Bandeja de entrada', 'Cuenta'], { timeout: 60_000 });
  // La pastilla se desliza desde la pestaña de la que se viene, aunque cada pantalla monte su barra.
  await barra.getByRole('link', { name: 'Feed' }).click();
  const pastilla = barra.locator('i');
  await expect(barra.getByRole('link', { name: 'Feed' })).toHaveAttribute('aria-current', 'page', { timeout: 60_000 });
  await expect(pastilla).toHaveAttribute('style', /translateX\(100%\)/);
  expect(await pastilla.evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0);
  await barra.getByRole('link', { name: 'Bandeja' }).click();
  await expect(page.locator('[data-conversacion]').first()).toHaveAttribute('href', /\/portal\/.+\/mensajes$/, { timeout: 60_000 });
  await captura(page, 'bandeja');
});

test('Bandeja: último mensaje, hora y sin leer por estudio, lo más reciente arriba', async ({ page }) => {
  const mensajes = [{ slug: 'nucleo-reformer', texto: 'Te guardo el sitio del jueves.', en: enDias(-1), sinLeer: true }];
  await montar(page, () => ({ status: 200, body: { ...DATOS, mensajes } }));
  const pedida = page.waitForRequest((r) => r.url().includes('/api/app/mis-estudios') && r.url().includes('mensajes=1'), { timeout: 60_000 });
  await page.goto('/app/bandeja');
  await pedida;
  const filas = page.locator('[data-conversacion]');
  await expect(filas).toHaveCount(2, { timeout: 60_000 });
  await expect(filas.first()).toHaveAttribute('data-conversacion', 'nucleo-reformer');
  await expect(filas.first()).toContainText('Te guardo el sitio del jueves.');
  await expect(filas.first().locator('time')).not.toBeEmpty();
  await expect(filas.first().getByRole('img', { name: 'Sin leer' })).toBeVisible();
  // El otro, sin mensajes: la invitación de siempre, sin hora ni punto.
  await expect(filas.nth(1)).toContainText('Escribe a tu estudio');
  await expect(filas.nth(1).locator('time, .gl-punto')).toHaveCount(0);
  await captura(page, 'bandeja-con-mensajes');
});

// «Continuar» crea fichas y firma condiciones: qué se manda, a quién, y que un fallo no pase por éxito.
async function elegirConGuardado(page: Page, suyos: typeof DATOS.estudios, respuestaAlta: () => number) {
  await montar(page, () => ({ status: 200, body: { nombre: 'Lucía', estudios: suyos, propias: [], proximas: [] } }), { datos_app: true, nombre: 'Lucía Prueba' });
  const altas: Record<string, unknown>[] = [];
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: ESTUDIOS })));
  await page.route('**/api/app/seguir', (r) => r.fulfill(json({ slugs: ['alba-pilates'] })));
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json({ studio: { id: 'studio-alba', slug: 'alba-pilates', nombre: 'Alba Pilates', politicaPrivacidad: 'Privacidad de Alba', terminosServicio: 'Condiciones de Alba' } })));
  await page.route('**/api/public/socio', (r) => {
    altas.push(r.request().postDataJSON() as Record<string, unknown>);
    const status = respuestaAlta();
    return r.fulfill(json(status === 200 ? { ok: true } : { error: 'no' }, status));
  });
  await page.goto('/app/buscar?elegir=1');
  await page.getByRole('button', { name: 'Más tarde' }).click({ timeout: 60_000 });
  await expect(page.getByText('Al continuar te unes a Alba Pilates y aceptas')).toBeVisible({ timeout: 60_000 });
  return altas;
}

test('elegir: sin pulsar Continuar no se da de alta; al pulsarlo, una ficha con su aceptación', async ({ page }) => {
  const altas = await elegirConGuardado(page, [], () => 200);
  await captura(page, 'elegir-guardado');
  // Toda la tarjeta marca y desmarca.
  await page.locator('[data-resultado="nucleo-reformer"]').click({ force: true });
  await expect(page.getByRole('button', { name: 'Seguir Núcleo Reformer' })).toHaveAttribute('aria-pressed', 'true');
  await captura(page, 'elegir-dos');
  await page.getByRole('button', { name: 'Seguir Núcleo Reformer' }).click();
  await expect(page.getByRole('button', { name: 'Seguir Núcleo Reformer' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'sus condiciones y su política de privacidad' }).click();
  await page.getByRole('dialog').getByText('Alba Pilates').click();
  await expect(page.getByRole('dialog')).toContainText('Condiciones de Alba');
  await captura(page, 'elegir-condiciones');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  expect(altas).toEqual([]);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('¡Ya está!')).toBeVisible();
  await page.waitForTimeout(1050);
  await captura(page, 'elegir-correcto');
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(altas).toHaveLength(1);
  expect(altas[0]).toMatchObject({ accion: 'registrar', studioId: 'studio-alba', nombre: 'Lucía Prueba', aceptacion: { firma: 'Lucía Prueba' } });
  expect(altas[0]).not.toHaveProperty('marketing');
});

test('elegir: si el alta falla, se dice y no se entra', async ({ page }) => {
  const altas = await elegirConGuardado(page, [], () => 500);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('No hemos podido unirte a Alba Pilates.', { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/app\/buscar\?elegir=1$/);
  expect(altas).toHaveLength(1);
  await captura(page, 'elegir-fallo');
});

test('elegir: en un estudio donde ya es cliente no se vuelve a firmar', async ({ page }) => {
  const altas = await elegirConGuardado(page, [DATOS.estudios[0]], () => 200);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 60_000 });
  expect(altas).toEqual([]);
});

test('cuenta nueva: nombre y apellidos, se guardan juntos y sale la bienvenida', async ({ page }) => {
  await montar(page, () => ({ status: 200, body: { nombre: null, estudios: [], propias: [], proximas: [] } }), {});
  const guardado: Record<string, unknown>[] = [];
  let falla = true;
  await page.route('**/auth/v1/user*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (r.request().method() !== 'PUT') return r.fulfill(json(USUARIO));
    guardado.push((r.request().postDataJSON() as { data: Record<string, unknown> }).data);
    return r.fulfill(falla ? json({ message: 'no' }, 422) : json(USUARIO));
  });
  await page.goto('/app/datos');
  await page.getByLabel('Nombre').fill('Lucía', { timeout: 60_000 });
  await page.getByLabel('Apellidos').fill('Prueba Ruiz');
  await captura(page, 'alta-nombre');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByText('No se ha podido guardar. Inténtalo de nuevo.')).toBeVisible();
  await expect(page.getByText('Tu cuenta se ha creado')).toHaveCount(0);
  falla = false;
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('heading', { name: '¡Te damos la bienvenida, Lucía!' })).toBeVisible();
  expect(guardado.at(-1)).toMatchObject({ nombre: 'Lucía Prueba Ruiz', datos_app: true });
  await page.waitForTimeout(1100);
  await captura(page, 'alta-bienvenida');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/app\/codigo$/, { timeout: 60_000 });
});

test('sesión caducada y sin red para renovarla: ofrece reintentar, no pide el correo otra vez', async ({ page }) => {
  test.setTimeout(240_000);
  await montar(page, () => ({ status: 200, body: DATOS }));
  await page.addInitScript(([token, usuario]) => {
    if (sessionStorage.getItem('e2e-caducada')) return;
    sessionStorage.setItem('e2e-caducada', '1');
    localStorage.setItem('sb-portal-auth', JSON.stringify({ access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 1000, expires_in: 3600, user: usuario }));
  }, [tokenDeSesion('auth-lucia'), USUARIO] as const);
  let hayRed = false;
  await page.route('**/auth/v1/token*', (r) => {
    if (!hayRed) return r.abort('internetdisconnected');
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    return r.fulfill(json({ access_token: tokenDeSesion('auth-lucia'), refresh_token: 'e2e-refresh-2', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: USUARIO }));
  });
  await page.goto('/app');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('bienvenida')).toHaveCount(0);
  hayRed = true;
  // auth-js no vuelve a intentarlo en el acto tras un fallo: se pulsa como lo haría ella, hasta que entra.
  await expect(async () => {
    const boton = page.getByRole('button', { name: 'Reintentar' });
    if (await boton.isVisible()) await boton.click();
    await expect(page).toHaveURL(/\/app\/inicio$/, { timeout: 5_000 });
  }).toPass({ timeout: 100_000 });
});

for (const [ancho, alto] of [[512, 1112], [390, 844]] as const) {
  test(`Cuenta a ${ancho}x${alto}: al final de la pantalla, la barra no tapa «Cerrar sesión»`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await montar(page, () => ({ status: 200, body: DATOS }));
    await page.goto('/app/cuenta');
    const salir = page.getByRole('button', { name: 'Cerrar sesión' });
    await expect(salir).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `test-results/seo-evidencia/clientes/cuenta-${ancho}-arriba.png` });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.screenshot({ path: `test-results/seo-evidencia/clientes/cuenta-${ancho}-abajo.png` });
    const boton = (await salir.boundingBox())!;
    const barra = (await page.locator('nav.gl-barra').boundingBox())!;
    expect(boton.y + boton.height).toBeLessThanOrEqual(barra.y);
  });
}
