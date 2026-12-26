import { test, expect, type Page, type Route } from '@playwright/test';
import { STUDIO_ID, json, montarAlta } from './onboarding-andamio';

// ─────────────────────────────────────────────────────────────────────────────
// La piel nueva del alta (components/alta-nueva/foco/): registro y bienvenida con
// el mismo marco. La lógica es la de siempre y sus casos (validación, OTP, plan,
// direcciones…) ya los prueban alta-nueva-registro y alta-nueva-tu-estudio con la
// otra piel; aquí, lo que esta cambia y lo que NO se puede romper al cambiarla:
//   · el formulario vale antes de que haya JavaScript (#3377);
//   · un guardado que falla se dice y no avanza;
//   · se llega de «Dónde está» a la sala creada, sin duplicarla al reintentar.
//
// ⚠️ Cada camino de fallo cuenta sus intentos: «no avanzó» también sería verdad si
// no se hubiera intentado nada.
// ─────────────────────────────────────────────────────────────────────────────

const ALTA = '/crear-estudio?alta=nueva&login=nuevo';
const CORS = { 'access-control-allow-origin': '*' };
/** A dónde pasa un estudio recién creado. El proyecto de Safari se presenta como un iPhone, y ahí `/dashboard` es Tentare Manager. */
const bienvenida = () => (test.info().project.name === 'webkit-publico' ? '/primeros-pasos' : '/dashboard');

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 180_000 });

const titulo = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const seguir = (page: Page, name = 'Seguir') => page.getByRole('button', { name, exact: true });

/**
 * Nada que se lea o se pulse queda fuera a lo ancho. No vale el `scrollWidth` de `.al`: cuenta también la luz del
 * fondo, que se mueve por fuera a propósito y está recortada.
 */
async function sinDesborde(page: Page) {
  const fuera = () => page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    const malos = [...document.querySelectorAll<HTMLElement>('.al-cab *, .al-linea *, .al-engrande, .al-hoja *')].filter((e) => {
      if (e.closest('[aria-hidden="true"], .sr-only')) return false;
      const c = e.getBoundingClientRect();
      return c.width > 0 && (c.left < -1 || c.right > ancho + 1);
    }).map((e) => `${e.tagName.toLowerCase()}.${e.className}: ${e.textContent?.slice(0, 40)}`);
    if (document.documentElement.scrollWidth > ancho) malos.push('la página entera');
    return malos;
  });
  await expect.poll(fuera, { message: 'nada se sale a lo ancho', timeout: 5_000 }).toEqual([]);
}

/** El Calendario con «Tu primera clase» abierta. Se quita `?primera=1` nada más leerlo: mirar la dirección entera era una carrera. */
async function enLaPrimeraClase(page: Page) {
  await expect(page.getByRole('heading', { name: '¿Qué clase vas a dar?' })).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe('/calendario');
}

// La carpeta que el CI ya sube de cada PR (ci.yml): sin preview de Vercel, el diseño se revisa ahí. Datos inventados.
const FOTOS = 'test-results/capturas-rendimiento/alta';

type Tamano = readonly [donde: string, ancho: number, alto: number];
const MOVIL: Tamano = ['movil', 390, 844];
const IPAD: Tamano[] = [['ipad-vertical', 820, 1180], ['ipad-horizontal', 1180, 820]];
const ESCRITORIO: Tamano = ['escritorio', 1440, 900];

/** El proyecto de Safari es un iPhone (pinta al triple): ahí, iPhone e iPad. El escritorio, en Chrome. */
const enEsteNavegador = (todos: Tamano[]) => todos.filter((t) => t !== ESCRITORIO || test.info().project.name !== 'webkit-publico');

/** Hasta que acaba de moverse, no un tiempo fijo: en el CI, Safari puede tardar más de un segundo en pintar un fotograma. */
async function quieta(page: Page) {
  await page.evaluate(async () => {
    const fotograma = () => new Promise(requestAnimationFrame);
    const vivas = () => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().endTime) < 4_000);
    const tope = Date.now() + 15_000;
    do { await fotograma(); await fotograma(); } while (vivas().length && Date.now() < tope);
  });
}

/** La pantalla que hay delante, en cada tamaño: que nada se salga y cómo se ve. `ALTA_FOTOS=ipad`: solo esos, para ir por tandas. */
async function fotos(page: Page, n: string, todos: Tamano[] = [MOVIL, ...IPAD, ESCRITORIO]) {
  const tamanos = enEsteNavegador(todos);
  for (const [donde, width, height] of tamanos.filter(([d]) => d.startsWith(process.env.ALTA_FOTOS ?? ''))) {
    await page.setViewportSize({ width, height });
    await quieta(page);
    await sinDesborde(page);
    await page.screenshot({ path: `${FOTOS}/${test.info().project.name}/${donde}-${n}.png` });
  }
  const [, width, height] = tamanos.at(-1)!;
  await page.setViewportSize({ width, height });
}

test.describe('registro', () => {
  const nombre = (page: Page) => page.getByRole('textbox', { name: 'Nombre de tu estudio' });
  const crear = (page: Page) => page.getByRole('button', { name: 'Crear mi estudio' });

  async function retenerJs(page: Page) {
    let soltar = () => {};
    const puerta = new Promise<void>((ok) => { soltar = ok; });
    await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, async (route) => { await puerta; await route.continue(); });
    return () => soltar();
  }

  test('sin JavaScript todavía: los campos se ven y se escriben, pulsar no recarga, y al arrancar no se pierde nada', async ({ page }) => {
    await page.route('**/api/alta/**', (r) => json(r, { ok: true }));
    const soltar = await retenerJs(page);
    await page.goto(ALTA, { waitUntil: 'commit' });
    await expect(titulo(page, 'Crea tu estudio en Tentare')).toBeVisible();
    await nombre(page).fill('Estudio Alba');
    await page.getByRole('textbox', { name: 'Tu email' }).fill('prueba-tentare@example.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('mi perro come peras');
    await page.evaluate(() => { (window as unknown as { sinRecarga?: boolean }).sinRecarga = true; });
    await expect(crear(page)).toBeDisabled();
    await crear(page).click({ force: true });
    await page.getByLabel('Contraseña', { exact: true }).press('Enter');
    soltar();
    await expect(page.getByTestId('direccion-prevista')).toHaveText('tentare.app/portal/estudio-alba', { timeout: 30_000 });
    await expect(nombre(page)).toHaveValue('Estudio Alba');
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('mi perro come peras');
    await expect(crear(page)).toBeEnabled();
    expect(await page.evaluate(() => (window as unknown as { sinRecarga?: boolean }).sinRecarga)).toBe(true);
    await expect(page.getByText('La página está tardando')).toHaveCount(0);
    await sinDesborde(page);
  });

  test('si el JavaScript no llega nunca, lo dice con un enlace para recargar', async ({ page }) => {
    await retenerJs(page);
    await page.goto(ALTA, { waitUntil: 'commit' });
    await expect(page.getByText('La página está tardando')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('link', { name: 'recárgala' })).toBeVisible();
  });

  test('crear la cuenta lleva al código sin que nadie recargue, y «Cambiar email» vuelve con lo escrito', async ({ page }) => {
    let altas = 0;
    await page.route('**/api/alta/**', (r) => json(r, { ok: true }));
    await page.route('**/rest/v1/rpc/slug_estudio_disponible', (r) => json(r, true));
    await page.route('**/auth/v1/signup**', (r) => {
      altas += 1;
      return json(r, { user: { id: 'u1', email: 'prueba-tentare@example.com', identities: [{ id: 'i1' }] }, session: null });
    });
    await page.goto(ALTA);
    await expect(async () => {
      await nombre(page).fill('Estudio Alba');
      await expect(page.getByTestId('direccion-prevista')).toHaveText('tentare.app/portal/estudio-alba', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('textbox', { name: 'Tu email' }).fill('prueba-tentare@example.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('mi perro come peras');
    await fotos(page, '0-cuenta');
    await crear(page).dblclick();
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('prueba-tentare@example.com')).toBeVisible();
    expect(altas, 'dos pulsaciones, una cuenta').toBe(1);
    await fotos(page, '0-codigo');
    await page.getByRole('button', { name: 'Cambiar email' }).click();
    await expect(titulo(page, 'Crea tu estudio en Tentare')).toBeVisible();
    await expect(nombre(page)).toHaveValue('Estudio Alba');
  });

  test('con el código, el estudio nace y pasa sola a su bienvenida: en un teléfono, sin abrir Tentare Manager en medio', async ({ page }) => {
    const parte = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const user = { id: 'u1', email: 'prueba-tentare@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    const sesion = { access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: 'u1', role: 'authenticated', exp: 4102444800 })}.firma-de-mentira`, refresh_token: 'refresco' };
    let estudios = 0;
    await page.route('**/api/alta/**', (r) => json(r, { ok: true }));
    await page.route('**/auth/v1/signup**', (r) => json(r, { user: { ...user, identities: [{ id: 'i1' }] }, session: null }));
    await page.route('**/api/auth/otp/verificar', (r) => json(r, { ok: true, session: sesion }));
    await page.route('**/auth/v1/token**', (r) => json(r, { ...sesion, token_type: 'bearer', expires_in: 31536000, user }));
    await page.route('**/auth/v1/user**', (r) => json(r, user));
    await page.route('**/rest/v1/**', (r) => json(r, []));
    await page.route('**/rest/v1/rpc/slug_estudio_disponible', (r) => json(r, true));
    await page.route('**/rest/v1/studios**', (r) => {
      if (r.request().method() !== 'POST') return json(r, []);
      estudios += 1;
      return json(r, [{ id: 's1', slug: 'estudio-alba' }], 201);
    });
    await page.goto(ALTA);
    await expect(async () => {
      await nombre(page).fill('Estudio Alba');
      await expect(page.getByTestId('direccion-prevista')).toHaveText('tentare.app/portal/estudio-alba', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('textbox', { name: 'Tu email' }).fill('prueba-tentare@example.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('mi perro come peras');
    await crear(page).click();
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible({ timeout: 20_000 });
    const sale = page.waitForRequest((r) => r.isNavigationRequest() && r.frame() === page.mainFrame(), { timeout: 60_000 });
    await page.getByRole('textbox', { name: 'Dígito 1 de 6' }).fill('123456');
    await expect(titulo(page, 'Estudio Alba ya existe')).toBeVisible({ timeout: 30_000 });
    expect(new URL((await sale).url()).pathname).toBe(bienvenida());
    expect(estudios).toBe(1);
  });
});

/** La bienvenida con la piel nueva y lo que escribe, contado. */
async function montar(page: Page, o: {
  estudio?: Record<string, unknown>; pantalla?: string;
  /** Cuántas veces falla cada cosa antes de ir bien. */
  falla?: { horario?: number; sala?: number };
  /** La primera sala entra en la base, pero su respuesta se pierde. */
  respuestaPerdida?: boolean;
} = {}) {
  const quedan = { horario: 0, sala: 0, ...o.falla };
  const escrito = { nombre: [] as unknown[], horario: 0, publicar: [] as unknown[], salas: [] as Record<string, unknown>[], salasIntentos: 0 };
  const pet = await montarAlta(page, {
    ruta: bienvenida(),
    estudio: o.estudio,
    antes: async (p) => {
      if (o.pantalla) {
        await p.addInitScript(([id, pa]) => {
          const clave = `tentare-alta-nueva:${id}`;
          if (!localStorage.getItem(clave)) localStorage.setItem(clave, JSON.stringify({ pantalla: pa }));
        }, [STUDIO_ID, o.pantalla] as const);
      }
      await p.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { altaNueva: true, onboardingNuevo: true }));
      await p.route('**/auth/v1/user**', (r: Route) => {
        const req = r.request();
        if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        const datos = (req.method() === 'PUT' ? req.postDataJSON()?.data ?? {} : {}) as Record<string, unknown>;
        if (req.method() === 'PUT') escrito.nombre.push(datos.nombre);
        return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({
          id: 'auth-e2e-duena', email: 'duena@example.com', aud: 'authenticated', role: 'authenticated',
          app_metadata: {}, user_metadata: datos, created_at: '2026-01-01T00:00:00Z',
        }) });
      });
      await p.route('**/rest/v1/studio_horario**', (r) => {
        if (r.request().method() !== 'POST') return json(r, []);
        escrito.horario += 1;
        if (quedan.horario > 0) { quedan.horario -= 1; return json(r, { message: 'fallo de prueba' }, 500); }
        return json(r, [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dia_semana: d })));
      });
      await p.route('**/rest/v1/salas**', (r) => {
        if (r.request().method() === 'PATCH') return json(r, [{ id: 'sala' }]);
        if (r.request().method() !== 'POST') return json(r, []);
        escrito.salasIntentos += 1;
        // La primera sala siempre entra: lo que falla es lo que venga después.
        if (escrito.salasIntentos > 1 && quedan.sala > 0) { quedan.sala -= 1; return json(r, { message: 'fallo de prueba' }, 500); }
        const fila = r.request().postDataJSON();
        const nueva = (Array.isArray(fila) ? fila[0] : fila) as Record<string, unknown>;
        if (escrito.salas.some((s) => s.id === nueva.id)) return json(r, { code: '23505', message: 'duplicate key value' }, 409);
        escrito.salas.push(nueva);
        if (o.respuestaPerdida && escrito.salasIntentos === 1) return r.abort('connectionreset');
        return json(r, Array.isArray(fila) ? fila : [fila], 201);
      });
      await p.route('**/api/alta/paso', (r) => json(r, { ok: true, apuntado: true }));
      await p.route('**/api/theme/publish', (r) => {
        escrito.publicar.push(r.request().postDataJSON());
        return json(r, { primary: '#2F6F8F', secondary: '#5A6142', logoUrl: null, radius: 12 });
      });
    },
  });
  return { pet, escrito };
}

// El último tamaño es el del recorrido; los de antes, solo para comprobar que ahí también cabe.
for (const [donde, tamanos] of [['iPhone', [MOVIL]], ['iPad y escritorio', [...IPAD, ESCRITORIO]]] as const) {
  test(`bienvenida en ${donde}: de «Dónde está» a la sala creada y la primera clase`, async ({ page }) => {
    const [, ancho, alto] = enEsteNavegador([...tamanos]).at(-1)!;
    await page.setViewportSize({ width: ancho, height: alto });
    const { pet, escrito } = await montar(page);
    const foto = (n: string) => fotos(page, n, [...tamanos]);

    // Estudio: solo el nombre es obligatorio.
    await expect(titulo(page, 'Dónde está tu estudio')).toBeVisible({ timeout: 60_000 });
    await seguir(page).click();
    await expect(page.getByText('Escribe tu nombre')).toBeVisible();
    await expect(page.getByLabel('Cómo te llamas')).toBeFocused();
    await page.getByLabel('Cómo te llamas').fill('Lucía Prueba');
    await foto('1-estudio');
    await seguir(page).click();

    // Horario: con «Mañana y tarde» puesto; sin ningún día no se sigue.
    await expect(titulo(page, 'Cuándo abre tu estudio')).toBeVisible();
    expect(escrito.nombre).toEqual(['Lucía Prueba']);
    const sede = pet.patches.find((p) => 'onb_centros' in p)!;
    for (const k of ['direccion', 'codigo_postal', 'ciudad']) expect(sede, `sin ${k} no se escribe vacío`).not.toHaveProperty(k);
    await expect(page.getByTestId('resumen-semana')).toContainText('Abres de');
    await foto('2-horario');
    await seguir(page).click();

    // Clientes: nada elegido; al contestar sale por dónde los trae.
    await expect(titulo(page, '¿Con qué lo llevas ahora?')).toBeVisible();
    expect(escrito.horario).toBe(1);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(seguir(page)).toHaveCount(0);
    await page.getByRole('radio', { name: /programa/i }).first().click();
    await page.getByRole('radio', { name: 'TIMP' }).click();
    await expect(page.getByTestId('via-programa')).toContainText('de TIMP');
    await page.getByRole('button', { name: 'Otras formas' }).click();
    await expect(page.getByRole('radiogroup', { name: '¿Cómo los traes?' }).getByRole('radio')).toHaveCount(3);
    await foto('3-clientes');
    await seguir(page).click();

    // Marca: el color, y «Terminar» lo publica.
    await expect(titulo(page, 'Que se vea tu estudio')).toBeVisible();
    expect(pet.patches.some((p) => 'onb_software_anterior' in p)).toBe(true);
    await page.getByLabel(/Código del color/).fill('#2F6F8F');
    await expect(page.getByTestId('contraste')).toContainText(/lee/i);
    await foto('4-marca');
    await seguir(page, 'Terminar').click();

    // Felicidades: solo lo que ha quedado hecho.
    await expect(titulo(page, '¡Felicidades, Lucía!')).toBeVisible({ timeout: 10_000 });
    expect(escrito.publicar).toHaveLength(1);
    const logros = page.getByTestId('logros');
    await expect(logros).toContainText('tentare.app/portal/studio-carmen');
    await expect(logros).toContainText('Tus clientes de TIMP, preparados para traer');
    await expect(logros).toContainText('Tu color');
    await expect(logros, 'no puso dirección: no se le dice que la tiene').not.toContainText('dirección');
    await page.waitForTimeout(900);
    await foto('5-felicidades');
    await seguir(page).click();

    // Primeros pasos: la sala delante de la clase, y su dirección pendiente.
    await expect(titulo(page, 'Ahora, tus primeros pasos')).toBeVisible();
    const pasos = page.getByTestId('primeros-pasos-alta').locator('li');
    await expect(pasos.nth(0)).toContainText('Crea tu sala');
    await expect(pasos.nth(1)).toContainText('Crea tu primera clase');
    await expect(page.getByTestId('primeros-pasos-alta')).toContainText('Pon tu dirección');
    await page.getByTestId('opciones-foco').getByRole('button').first().click();
    await foto('6-primeros-pasos');
    await seguir(page, 'Crear mi sala').click();

    // Tu sala.
    await expect(titulo(page, 'Tu sala')).toBeVisible();
    expect(pet.patches.some((p) => 'onb_prioridad' in p)).toBe(true);
    await page.getByLabel('Nombre').fill('Sala Reformer');
    await page.getByRole('button', { name: 'Una plaza más' }).click();
    await page.getByRole('button', { name: 'Una plaza más' }).click();
    await foto('7-sala');
    await seguir(page, 'Crear mi primera clase').click();

    await enLaPrimeraClase(page);
    expect(escrito.salas).toHaveLength(1);
    expect(escrito.salas[0]).toMatchObject({ nombre: 'Sala Reformer', capacidad: 10 });
    expect(pet.patches.some((p) => 'bienvenida_vista_en' in p)).toBe(true);
  });
}

test('si el horario no se guarda, lo dice y no avanza; al reintentar, sigue', async ({ page }) => {
  const { escrito } = await montar(page, { pantalla: 'horario', falla: { horario: 1 } });
  await expect(titulo(page, 'Cuándo abre tu estudio')).toBeVisible({ timeout: 60_000 });
  await seguir(page).click();
  await expect(page.getByTestId('error-guardar')).toContainText('No hemos podido guardar');
  expect(escrito.horario).toBe(1);
  await expect(titulo(page, 'Cuándo abre tu estudio')).toBeVisible();
  await seguir(page).click();
  await expect(titulo(page, '¿Con qué lo llevas ahora?')).toBeVisible();
  expect(escrito.horario).toBe(2);
});

test('si la segunda sala falla, reintentar no repite la primera', async ({ page }) => {
  const { pet, escrito } = await montar(page, { pantalla: 'sala', falla: { sala: 1 } });
  await expect(titulo(page, 'Tu sala')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Añadir otra sala' }).click();
  await seguir(page, 'Crear mi primera clase').click();
  await expect(page.getByTestId('error-guardar')).toContainText('No hemos podido crear «Sala 2»');
  expect(escrito.salasIntentos).toBe(2);
  expect(pet.patches.some((p) => 'bienvenida_vista_en' in p), 'sin las salas, el alta no se da por terminada').toBe(false);
  await seguir(page, 'Crear mi primera clase').click();
  await enLaPrimeraClase(page);
  expect(escrito.salas.map((s) => s.nombre)).toEqual(['Sala 1', 'Sala 2']);
});

test('si la sala entró pero se perdió la respuesta, reintentar no crea otra', async ({ page }) => {
  const { escrito } = await montar(page, { pantalla: 'sala', respuestaPerdida: true });
  await expect(titulo(page, 'Tu sala')).toBeVisible({ timeout: 60_000 });
  await seguir(page, 'Crear mi primera clase').click();
  await expect(page.getByTestId('error-guardar')).toBeVisible({ timeout: 30_000 });
  await seguir(page, 'Crear mi primera clase').click();
  await enLaPrimeraClase(page);
  expect(escrito.salasIntentos, 'se intentó dos veces').toBeGreaterThanOrEqual(2);
  expect(escrito.salas).toHaveLength(1);
});

test('un doble clic no contesta por la pantalla que acaba de llegar', async ({ page }) => {
  await montar(page, { pantalla: 'felicidades' });
  await expect(titulo(page, /Felicidades/)).toBeVisible({ timeout: 60_000 });
  // Se mira dentro de la página, en el mismo fotograma en que llega: desde fuera, un Mac lento lo falsearía.
  const alcance = await page.evaluate(async () => {
    const boton = () => [...document.querySelectorAll<HTMLButtonElement>('.al-hoja .al-nav button')].at(-1)!;
    const alcanzable = () => {
      boton().scrollIntoView({ block: 'center', behavior: 'instant' });
      const c = boton().getBoundingClientRect();
      return boton().contains(document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2));
    };
    for (let i = 0; i < 300 && !alcanzable(); i++) await new Promise(requestAnimationFrame);
    const antes = alcanzable();
    boton().click();
    while (!document.querySelector('h1')!.textContent!.includes('primeros pasos')) await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const alLlegar = alcanzable();
    const tope = Date.now() + 10_000;
    while (!alcanzable() && Date.now() < tope) await new Promise(requestAnimationFrame);
    return { antes, alLlegar, despues: alcanzable() };
  });
  expect(alcance).toEqual({ antes: true, alLlegar: false, despues: true });
});

test('girar el iPad deja la hoja en su sitio, sin que vuele como al cambiar de pantalla', async ({ page }) => {
  const [[, ancho, alto]] = IPAD;
  await page.setViewportSize({ width: ancho, height: alto });
  await montar(page, { pantalla: 'marca' });
  await expect(titulo(page, 'Que se vea tu estudio')).toBeVisible({ timeout: 60_000 });
  await quieta(page);
  for (const [width, height] of [[alto, ancho], [ancho, alto]]) {
    await page.setViewportSize({ width, height });
    const tras = await page.evaluate(async (w) => {
      while (window.innerWidth !== w) await new Promise(requestAnimationFrame);
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const de = (q: string) => document.querySelector(q)!;
      return {
        vuelan: ['.al-caja', '.al-hoja'].flatMap((q) => de(q).getAnimations()).filter((a) => !(a instanceof CSSTransition) && a.playState === 'running').length,
        pisaLosPasos: de('.al-hoja').getBoundingClientRect().top < de('.al-linea').getBoundingClientRect().bottom,
      };
    }, width);
    expect(tras, `a ${width} de ancho`).toEqual({ vuelan: 0, pisaLosPasos: false });
  }
});

test('dos salas con el mismo nombre: lo dice en la repetida y no crea ninguna', async ({ page }) => {
  const { escrito } = await montar(page, { pantalla: 'sala' });
  await expect(titulo(page, 'Tu sala')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Añadir otra sala' }).click();
  await page.getByLabel('Nombre').nth(1).fill('sala 1');
  await seguir(page, 'Crear mi primera clase').click();
  await expect(page.getByText('Ya tienes una sala con ese nombre')).toBeVisible();
  expect(escrito.salasIntentos).toBe(0);
});

test('recargar vuelve a la pantalla en que estaba, y «Ir a mi panel» sella el alta', async ({ page }) => {
  const { pet } = await montar(page);
  await expect(titulo(page, 'Dónde está tu estudio')).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Cómo te llamas').fill('Lucía');
  await seguir(page).click();
  await expect(titulo(page, 'Cuándo abre tu estudio')).toBeVisible();
  await page.reload();
  await expect(titulo(page, 'Cuándo abre tu estudio')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Ir a mi panel' }).click();
  await expect.poll(() => pet.patches.some((p) => 'bienvenida_vista_en' in p)).toBe(true);
  await expect(titulo(page, 'Cuándo abre tu estudio')).toHaveCount(0, { timeout: 60_000 });
});

test('en el móvil, «Ver en grande» enseña la app y deja los campos fuera de alcance', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await montar(page);
  await expect(titulo(page, 'Dónde está tu estudio')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Ver en grande' }).click();
  await expect(page.locator('main.al-hoja')).toHaveAttribute('inert', '');
  await page.getByRole('button', { name: 'Volver' }).click();
  await expect(page.locator('main.al-hoja')).not.toHaveAttribute('inert');
  await page.getByLabel('Código postal').fill('35001');
  await expect(page.getByTestId('aviso-canarias')).toBeVisible();
  await page.getByRole('radio', { name: 'Varias' }).click();
  await expect(titulo(page, 'Dónde está tu primera sede')).toBeVisible();
  await expect(page.getByTestId('bloque-sedes')).toContainText('Ahora montamos la primera');
  await sinDesborde(page);
});

test.describe('con menos movimiento', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('se avanza igual, sin esperar a ninguna animación', async ({ page }) => {
    await montar(page, { pantalla: 'marca' });
    await expect(titulo(page, 'Que se vea tu estudio')).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Más tarde' }).click();
    await expect(titulo(page, /¡Felicidades/)).toBeVisible({ timeout: 2_000 });
  });
});
