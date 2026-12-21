import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager (Fase 2, 21-dic-2026), a tamaño de iPhone y con el dedo.
//
//   1. Propietaria: el día con la línea del negocio; abre una clase y marca una llegada.
//   2. Recepción: «Llegadas», reservas en vez de plazas, sin cifras de negocio.
//   3. Instructora: va por SUS rutas (`/api/portal/instructora/*` con el slug), nunca por las del equipo,
//      y en la lista solo toca «Ha venido».
//   4. Equipo con la clase terminada: «No ha venido» desde «⋯», y corregirlo desde la fila.
//   5. Sin red: abre con lo último leído y dice desde cuándo es; marcar no se ofrece.
//   6. Sin sesión → login con vuelta; sin segundo paso → /verificar-acceso con vuelta.
//   7. Cambiar de sede y cerrar sesión vacían lo guardado en el dispositivo.
//
// El servidor es un mock con estado. Lo que no está sembrado contesta 404 y se apunta: un test que pasa
// con la pantalla vacía porque «no lo mockeé» no vale (ver e2e/panel-sembrado.ts).
// Capturas solo si se pide (MANAGER_CAPTURAS=<carpeta fuera del repo>). Nunca se versionan.
// ─────────────────────────────────────────────────────────────────────────────

// `MANAGER_PEQUENO=1`: a tamaño de iPhone SE, para las capturas.
const VIEWPORT = process.env.MANAGER_PEQUENO ? { width: 375, height: 667 } : { width: 393, height: 852 };
test.use({ serviceWorkers: 'block', viewport: VIEWPORT, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const STORAGE_KEY = 'sb-example-auth-token';
const UID = 'u-manager-1';
const STUDIO = 'studio-centro';
const CAPTURAS = process.env.MANAGER_CAPTURAS;

type Rol = 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR';
type Estado = 'por-marcar' | 'asistio' | 'no-vino';
type Alumna = { reservaId: string; nombre: string; estado: Estado; origen?: 'PERSONA' | 'SISTEMA' | null };

const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const fmtHora = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

function clase(id: string, desdeAhoraMin: number, extra: Record<string, unknown> = {}) {
  const ini = Date.now() + desdeAhoraMin * 60_000;
  const inicio = new Date(ini).toISOString();
  const fin = new Date(ini + 55 * 60_000).toISOString();
  return {
    id, inicio, fin, fecha: fmtDia.format(new Date(inicio)), hora: fmtHora.format(new Date(inicio)), horaFin: fmtHora.format(new Date(fin)),
    tipo: 'Reformer', color: '#7c9a6d', sala: 'Sala 1', aforo: 8, confirmadas: 3, enEspera: 0, cancelada: false,
    instructora: 'Ana Ferrer', ...extra,
  };
}

function capacidades(rol: Rol) {
  const equipo = rol !== 'INSTRUCTOR';
  return { equipo, noVino: equipo, verDinero: rol === 'PROPIETARIO' || rol === 'RECEPCION', abrirPanel: equipo, llegadas: rol === 'RECEPCION' };
}

async function foto(page: Page, nombre: string) {
  if (!CAPTURAS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${CAPTURAS}/${nombre}.png` });
}

/** Monta Manager para un rol. Devuelve el registro de lo que se pidió. */
async function montar(page: Page, opciones: {
  rol: Rol;
  clases?: ReturnType<typeof clase>[];
  alumnas?: Alumna[];
  sesion?: 'ok' | 'sin-sesion' | 'doble-factor';
  sedes?: Array<{ id: string; nombre: string; rol: string }>;
  avisoAlQuitar?: string;
}) {
  const registro = { sinSembrar: [] as string[], llamadas: [] as string[], rangos: [] as Array<{ desde: string; hasta: string }>, escrituras: [] as Array<{ ruta: string; accion: string; reservaId?: string; slug?: string }>, sedeGuardada: [] as unknown[] };
  const clases = opciones.clases ?? [clase('c-ahora', -10), clase('c-tarde', 180, { confirmadas: 6, enEspera: 2 }), clase('c-antes', -240, { tipo: 'Mat' })];
  const alumnas = (opciones.alumnas ?? [
    { reservaId: 'r1', nombre: 'Laura M.', estado: 'por-marcar' },
    { reservaId: 'r2', nombre: 'Carmen R.', estado: 'por-marcar' },
    { reservaId: 'r3', nombre: 'Sofía G.', estado: 'no-vino' },
  ]).map((a) => ({ ...a }));

  // ⚠️ Comodines PRIMERO: gana la ruta registrada más tarde.
  await page.route('**/rest/v1/**', (r) => json(r, []));
  await page.route('**/api/**', (r) => {
    registro.sinSembrar.push(new URL(r.request().url()).pathname);
    return json(r, { error: 'sin sembrar' }, 404);
  });
  await page.route((u) => u.pathname === '/api/auth/doble-factor', (r) => json(r, { paso: 'ok' }));
  await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => {
    registro.llamadas.push('sesion');
    if (opciones.sesion === 'sin-sesion') return json(r, { error: 'No autorizado' }, 401);
    if (opciones.sesion === 'doble-factor') return json(r, { error: 'doble_factor_requerido' }, 403);
    return json(r, {
      rol: opciones.rol, studioId: STUDIO, slug: 'pilates-centro', estudio: 'Pilates Centro', nombre: 'Cloe Martín', capacidades: capacidades(opciones.rol),
    });
  });
  // getUser solo se pide para distinguir «sin equipo» de «sin sesión».
  await page.route('**/auth/v1/user**', (r) => json(r, { error: 'invalid' }, 401));

  const leerLista = () => ({ clase: { ...clases[0] }, alumnas });
  const escribir = async (r: Route, ruta: string) => {
    const b = r.request().postDataJSON() as { accion: string; reservaId?: string; sesionId: string; slug?: string };
    if (b.accion === 'leer') { registro.llamadas.push(`leer:${ruta}`); return json(r, leerLista()); }
    registro.escrituras.push({ ruta, accion: b.accion, reservaId: b.reservaId, slug: b.slug });
    const a = alumnas.find((x) => x.reservaId === b.reservaId)!;
    a.estado = b.accion === 'asistio' ? 'asistio' : b.accion === 'no-vino' ? 'no-vino' : 'por-marcar';
    a.origen = a.estado === 'por-marcar' ? null : 'PERSONA';
    const aviso = b.accion === 'quitar-no-vino' ? opciones.avisoAlQuitar : undefined;
    return json(r, { ok: true, estado: a.estado, cambio: true, ...(aviso ? { aviso } : {}) });
  };
  await page.route((u) => u.pathname === '/api/gestion/lista', (r) => escribir(r, 'gestion'));
  await page.route((u) => u.pathname === '/api/portal/instructora/lista', (r) => escribir(r, 'instructora'));
  await page.route((u) => u.pathname === '/api/gestion/agenda', (r) => {
    registro.llamadas.push('agenda:gestion');
    registro.rangos.push(r.request().postDataJSON() as { desde: string; hasta: string });
    return json(r, { clases });
  });
  await page.route((u) => u.pathname === '/api/portal/instructora/agenda', (r) => {
    const b = r.request().postDataJSON() as { slug?: string };
    registro.llamadas.push(`agenda:instructora:${b.slug}`);
    return json(r, { clases: clases.map(({ instructora: _i, ...c }) => ({ ...c, baja: null })), bajas: [], puedeCrearClases: false });
  });
  await page.route('**/rest/v1/rpc/mis_estudios**', (r) => json(r, opciones.sedes ?? [{ id: STUDIO, nombre: 'Pilates Centro', rol: opciones.rol }]));
  await page.route('**/rest/v1/sesion_activa**', (r) => { registro.sedeGuardada.push(r.request().postDataJSON()); return json(r, [], 201); });

  // Login y segundo paso son del panel: aquí solo importa que Manager mande allí con la vuelta bien puesta.
  for (const puerta of ['/login', '/verificar-acceso']) {
    await page.route((u) => u.pathname === puerta, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<p>${puerta}</p>` }));
  }
  // La sesión del panel. Un test la quita con `e2e-sin-sesion` en sessionStorage.
  await page.addInitScript(([k, id]) => {
    if (sessionStorage.getItem('e2e-sin-sesion')) return;
    localStorage.setItem(k, JSON.stringify({
      access_token: 't', refresh_token: 'r', expires_at: 4102444800, expires_in: 9e8, token_type: 'bearer',
      user: { id, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [STORAGE_KEY, UID] as const);
  return { registro, alumnas, clases };
}

const filaAlumna = (page: Page, nombre: string) => page.getByTestId('alumna-en-lista').filter({ hasText: nombre });

test('propietaria: el día con la línea del negocio, abre la clase de ahora y marca una llegada', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('resumen-dia')).toHaveText('3 clases · 12 de 24 plazas ocupadas');
  await expect(page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('6/8');
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('+2 en espera');
  await expect(page.getByRole('region', { name: 'Terminadas' })).toContainText('Mat');
  await expect(page.getByRole('region', { name: 'Ahora' })).toContainText('Ana Ferrer');
  // El marco móvil del panel (fondo negro, <main> sin relleno) no se cuela en Manager.
  const estilo = await page.evaluate(() => ({
    fondo: getComputedStyle(document.querySelector('.gm')!).backgroundColor,
    lienzo: getComputedStyle(document.documentElement).backgroundColor,
    arriba: getComputedStyle(document.querySelector('main.gm-pantalla')!).paddingTop,
  }));
  expect(estilo).toEqual({ fondo: 'rgb(247, 247, 247)', lienzo: 'rgb(247, 247, 247)', arriba: '12px' });
  await foto(page, 'm1-hoy-propietaria');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page).toHaveURL(/\/manager\/clase\/c-ahora$/);
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido');
  await foto(page, 'm2-lista');
  await filaAlumna(page, 'Laura M.').getByRole('button', { name: /Laura M\./ }).tap();
  await expect(page.getByTestId('resumen-lista')).toContainText('1 de 3 ha venido');
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
  expect(registro.escrituras).toEqual([{ ruta: 'gestion', accion: 'asistio', reservaId: 'r1', slug: undefined }]);
  // Antes de que termine la clase no se ofrece «No ha venido».
  await expect(page.getByRole('button', { name: /Más opciones/ })).toHaveCount(0);
  expect(registro.sinSembrar).toEqual([]);
});

test('recepción: «Llegadas» con reservas y sin cifras de negocio', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Llegadas', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Llegadas' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('resumen-dia')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('6 reservas');
  await expect(page.getByRole('region', { name: 'Más tarde' })).not.toContainText('6/8');
  await foto(page, 'm3-llegadas');
  expect(registro.llamadas).toContain('agenda:gestion');
  expect(registro.sinSembrar).toEqual([]);
});

test('instructora: sus rutas de siempre con el slug, y en la lista solo «Ha venido»', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('resumen-dia')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Ahora' })).not.toContainText('Ana Ferrer');
  expect(registro.llamadas).toContain('agenda:instructora:pilates-centro');
  expect(registro.llamadas).not.toContain('agenda:gestion');
  await foto(page, 'm4-hoy-instructora');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 30_000 });
  expect(registro.llamadas).toContain('leer:instructora');
  // «No vino» es del estudio: la fila no es un botón y se dice quién lo corrige.
  await expect(filaAlumna(page, 'Sofía G.').getByRole('button')).toHaveCount(0);
  await expect(page.getByText('«No vino» y «Sin comprobar» los corrige el estudio.')).toBeVisible();
  await filaAlumna(page, 'Carmen R.').getByRole('button', { name: /Carmen R\./ }).tap();
  await expect(filaAlumna(page, 'Carmen R.')).toHaveAttribute('data-fila', 'vino');
  expect(registro.escrituras).toEqual([{ ruta: 'instructora', accion: 'asistio', reservaId: 'r2', slug: 'pilates-centro' }]);
  await foto(page, 'm5-lista-instructora');
  expect(registro.sinSembrar).toEqual([]);
});

test('equipo con la clase terminada: «No ha venido» desde «⋯» y corregirlo desde la fila', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'MANAGER',
    clases: [clase('c-ahora', -120)],
    avisoAlQuitar: 'No-show quitado. Su penalización ya tenía un recibo: avisa a la propietaria para que lo revise.',
  });
  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 vinieron', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Laura M.' });
  await expect(hoja.getByRole('button', { name: 'No ha venido' })).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Cancelar' })).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await foto(page, 'm6-hoja');
  await hoja.getByRole('button', { name: 'No ha venido' }).tap();
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'no-vino');

  // Una fila «No vino» se corrige tocándola.
  await filaAlumna(page, 'Sofía G.').getByRole('button', { name: /Sofía G\./ }).tap();
  const hoja2 = page.getByRole('dialog', { name: 'Sofía G.' });
  await expect(hoja2.getByRole('button', { name: 'Ha venido' })).toBeVisible();
  await hoja2.getByRole('button', { name: 'Quitar «No vino»' }).tap();
  await expect(filaAlumna(page, 'Sofía G.')).toHaveAttribute('data-fila', 'por-marcar');
  // La gerencia no ve importes: el aviso habla de la propietaria, sin cifras.
  await expect(filaAlumna(page, 'Sofía G.').getByRole('status')).toContainText('avisa a la propietaria');
  expect(registro.escrituras.map((e) => `${e.accion}:${e.reservaId}`)).toEqual(['no-vino:r1', 'quitar-no-vino:r3']);
  expect(registro.sinSembrar).toEqual([]);
});

test('agenda: la semana de lunes a domingo, puntos en los días con clase y tocar un día enseña las suyas', async ({ page }) => {
  // Otro día de ESTA semana (de lunes a domingo, en la hora del estudio): mañana, o ayer si hoy es domingo.
  const hoy = fmtDia.format(new Date());
  const diaSemana = (new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lunes
  const salto = diaSemana === 6 ? -1 : 1;
  const { registro } = await montar(page, {
    rol: 'PROPIETARIO',
    clases: [clase('c-hoy', 30), clase('c-otro', salto * 24 * 60, { tipo: 'Mat' })],
  });
  await page.goto('/manager/agenda');
  const semana = page.getByRole('group', { name: 'Semana' });
  await expect(semana.getByRole('button')).toHaveCount(7, { timeout: 60_000 });
  await expect(semana.getByRole('button').nth(diaSemana)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByTestId('clase-manager')).toContainText('Reformer');
  await expect(semana.locator('[data-visible]')).toHaveCount(2);
  await foto(page, 'm9-agenda');

  // Una semana, de lunes a domingo: lo que el servidor acepta para el equipo.
  const { desde, hasta } = registro.rangos[0];
  expect(new Date(`${desde}T12:00:00Z`).getUTCDay()).toBe(1);
  expect((Date.parse(hasta) - Date.parse(desde)) / 86_400_000).toBe(6);

  await semana.getByRole('button').nth(diaSemana + salto).tap();
  await expect(page.getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByTestId('clase-manager')).toContainText('Mat');
  expect(registro.rangos).toHaveLength(1);
  expect(registro.sinSembrar).toEqual([]);
});

test('sin red: abre con lo último leído, dice desde cuándo y no ofrece marcar', async ({ page, context }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  await expect(page.getByTestId('resumen-dia')).toBeVisible({ timeout: 60_000 });

  // Se cae la red: la sesión y la agenda no contestan.
  await page.route((u) => u.pathname === '/api/gestion/sesion' || u.pathname === '/api/gestion/agenda', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await expect(page.getByTestId('resumen-dia')).toHaveText('3 clases · 12 de 24 plazas ocupadas', { timeout: 60_000 });
  await expect(page.getByRole('status').filter({ hasText: /^Sin conexión · datos de las \d\d:\d\d/ })).toBeVisible();
  await foto(page, 'm7-sin-red');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await expect(page.getByTestId('aviso-lista')).toHaveText('Sin conexión: para marcar necesitas red.');
  await expect(filaAlumna(page, 'Laura M.').getByRole('button')).toHaveCount(0);
  await context.setOffline(false);
});

test('sin sesión va al login con vuelta; sin segundo paso, a verificarlo con vuelta', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', sesion: 'doble-factor' });
  await page.goto('/manager/agenda');
  await expect(page).toHaveURL(/\/verificar-acceso\?volver=%2Fmanager%2Fagenda$/, { timeout: 60_000 });

  await page.evaluate(() => { localStorage.clear(); sessionStorage.setItem('e2e-sin-sesion', '1'); });
  await page.goto('/manager/hoy');
  await expect(page).toHaveURL(/\/login\?destino=%2Fmanager%2Fhoy$/, { timeout: 60_000 });
});

test('cambiar de sede guarda la nueva, vacía lo guardado y vuelve a Hoy; cerrar sesión también lo vacía', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'PROPIETARIO',
    sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'PROPIETARIO' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'PROPIETARIO' }],
  });
  await page.goto('/manager/hoy');
  await expect(page.getByTestId('resumen-dia')).toBeVisible({ timeout: 60_000 });
  const guardadas = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentare-manager:')).length);
  expect(await guardadas()).toBeGreaterThan(0);

  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Más' }).tap();
  await expect(page.getByRole('region', { name: 'Sede' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir el panel completo' })).toHaveAttribute('href', '/dashboard');
  await foto(page, 'm8-mas');
  await page.getByRole('button', { name: 'Pilates Norte' }).tap();
  await expect(page).toHaveURL(/\/manager\/hoy$/);
  await expect.poll(() => registro.sedeGuardada.length).toBe(1);
  expect(registro.sedeGuardada[0]).toMatchObject({ auth_user_id: UID, studio_id: 'studio-norte' });

  await expect(page.getByTestId('resumen-dia')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Más' }).tap();
  await page.route('**/auth/v1/logout**', (r) => r.fulfill({ status: 204 }));
  await page.getByRole('button', { name: 'Cerrar sesión' }).tap();
  await expect(page).toHaveURL(/\/login\?destino=%2Fmanager%2Fhoy$/, { timeout: 60_000 });
  expect(await guardadas()).toBe(0);
});
