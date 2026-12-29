import { test, expect, type Page, type Route } from '@playwright/test';
import { camaraQueEnsena, QR_E2E } from './camara-falsa';
import { cabeDeLado, clase, foto, json, montar, STORAGE_KEY, STUDIO } from './manager-sembrado';

// El modo kiosco de Tentare Manager, a tamaño de tableta y con el dedo. La cámara (falsa) enseña un QR de verdad y lo
// lee el lector real; el servidor es un mock.
//
//   1. Recepción lo enciende desde «Más»: cámara frontal, saluda y se cierra solo. Ni recargar ni ir a otra ruta lo
//      sacan de ahí; solo el PIN bueno.
//   2. Quien no pasa lee «Pasa por recepción»: ni el motivo, ni su nombre, ni nada que decidir. Con el QR delante no se
//      vuelve a preguntar al servidor.
//   3. Con dos clases a la vez, elige ella la suya.
//   4. Sin el PIN se cierra la sesión, también sin red, y ahí se acaba el kiosco.
//   5. Nada lo saca de la puerta ni cuenta lo que no debe: un estudio cerrado, un fallo del servidor, quedarse sin red
//      con la sesión caducada, o la cámara que se corta (vuelve sola).
//   6. Con él puesto no se abre el panel: ni escribiendo su dirección, ni con «atrás». Y lo que pide el servidor a quien
//      ha entrado (el segundo paso, un acceso que falla) espera a que alguien salga con el PIN.
//   7. El instructor no lo tiene; sin control de acceso con QR, tampoco el equipo: la propietaria lo activa allí mismo.
//
// Solo Chromium, como los otros lectores de QR: la cámara falsa es un lienzo.

test.use({ serviceWorkers: 'block', viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

type Cuerpo = Record<string, unknown>;
type Clase = ReturnType<typeof clase>;
const detalle = (c: Clase) => ({ id: c.id, inicio: c.inicio, fin: c.fin, cancelada: false, nombre: c.tipo, sala: c.sala, instructora: c.instructora });

/** El mostrador, con lo que contesta a cada lectura. */
async function sembrar(page: Page, contestar: (b: Cuerpo) => Cuerpo) {
  const lecturas: Cuerpo[] = [];
  await page.route((u) => u.pathname === '/api/acceso/escanear', (r: Route) => {
    const b = r.request().postDataJSON() as Cuerpo;
    lecturas.push(b);
    return json(r, {
      escaneoId: 11, alumna: { nombre: 'María García', foto: null }, clase: null, otraClase: null, candidatas: [], tipoAcceso: 'RESERVA', plazaFija: null,
      estadoReserva: 'CONFIRMADA', reservaId: 'r1', avisos: [], yaEntroEn: null, asistenciaMarcada: false, asistenciaAlTerminar: false, errorAsistencia: null,
      puerta: 'sin-kisi', acciones: [], claseEmpezada: true, ...contestar(b),
    });
  });
  return lecturas;
}

async function encender(page: Page) {
  await page.goto('/manager/mas');
  await page.getByRole('link', { name: 'Modo kiosco' }).tap({ timeout: 60_000 });
  const empezar = page.getByRole('button', { name: 'Empezar' });
  await empezar.tap();
  await expect(page.getByText('Escribe las 4 cifras del PIN.')).toBeVisible();
  await page.getByLabel('PIN de 4 cifras para salir').fill('0420');
  await empezar.tap();
  await expect(page.getByRole('heading', { name: 'Enseña tu QR' })).toBeVisible();
}
const respuesta = (page: Page) => page.getByTestId('kiosco-respuesta');

test('recepción: saluda a quien pasa y sigue; solo se sale con el PIN', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const { registro } = await montar(page, { rol: 'RECEPCION', clases: [ahora], qrAcceso: true });
  const lecturas = await sembrar(page, () => ({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', clase: detalle(ahora), asistenciaMarcada: true }));
  await camaraQueEnsena(page, QR_E2E);
  await page.addInitScript(() => {
    const de = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => { (window as unknown as { __camara: unknown }).__camara = c; return de(c); };
  });

  await encender(page);
  await expect(respuesta(page)).toContainText('Hola, María', { timeout: 30_000 });
  await expect(respuesta(page)).toContainText(`Reformer · ${ahora.hora} · Sala 1`);
  await expect(respuesta(page)).not.toContainText('García');
  await foto(page, 'k1-pasa');
  expect(lecturas).toEqual([{ lectura: QR_E2E, sesionId: null }]);
  expect(await page.evaluate(() => (window as unknown as { __camara: unknown }).__camara)).toEqual({ video: { facingMode: 'user' } });
  // Se cierra solo y, con el mismo QR delante, no vuelve a entrar.
  await expect(respuesta(page)).toHaveCount(0, { timeout: 8_000 });
  await page.waitForTimeout(5_000);
  expect(lecturas).toHaveLength(1);
  await page.evaluate(() => { (window as unknown as { __qrOculto: boolean }).__qrOculto = true; });
  await foto(page, 'k2-espera');

  // Ni barra, ni menú, ni otra pantalla: se vaya donde se vaya, y también tras recargar.
  for (const ruta of ['/manager/clientes', '/manager/hoy']) {
    await page.goto(ruta);
    await expect(page.getByRole('heading', { name: 'Enseña tu QR' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('navigation')).toHaveCount(0);
  }
  await cabeDeLado(page, 'el kiosco');

  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Salir del kiosco' });
  await hoja.getByLabel('PIN').fill('1234');
  await expect(hoja.getByRole('alert')).toHaveText('Ese no es el PIN.');
  await expect(hoja.getByLabel('PIN')).toHaveValue('');
  await foto(page, 'k3-pin');
  await hoja.getByLabel('PIN').fill('0420');
  await expect(page.getByRole('heading', { name: 'Llegadas', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Llegadas', level: 1 })).toBeVisible({ timeout: 60_000 });
  expect(registro.sinSembrar).toEqual([]);
});

test('quien no pasa solo lee que vaya a recepción, y no se le vuelve a preguntar al servidor', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  await montar(page, { rol: 'RECEPCION', clases: [ahora], qrAcceso: true });
  const lecturas = await sembrar(page, () => ({ veredicto: 'REVISAR', motivo: 'IMPAGO', clase: detalle(ahora), acciones: ['DEJAR_PASAR', 'NO_PERMITIR'] }));
  await camaraQueEnsena(page, QR_E2E);
  await encender(page);
  await expect(respuesta(page)).toHaveText('Pasa por recepciónTe atienden en un momento.', { timeout: 30_000 });
  await expect(respuesta(page).getByRole('button')).toHaveCount(0);
  await foto(page, 'k4-no-pasa');
  await expect(respuesta(page)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(3_000);
  expect(lecturas, 'su QR sigue delante: una sola lectura').toHaveLength(1);
});

test('con dos clases a la vez, elige a cuál viene', async ({ page }) => {
  const una = clase('c-una', -5);
  const otra = clase('c-otra', 5, { tipo: 'Mat', sala: 'Sala 2' });
  await montar(page, { rol: 'RECEPCION', clases: [una, otra], qrAcceso: true });
  const lecturas = await sembrar(page, (b) => (b.sesionId
    ? { veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', clase: detalle(otra), asistenciaMarcada: true }
    : { veredicto: 'REVISAR', motivo: 'VARIAS_CLASES', candidatas: [detalle(una), detalle(otra)] }));
  await camaraQueEnsena(page, QR_E2E);
  await encender(page);
  await expect(respuesta(page)).toContainText('¿A qué clase vienes?', { timeout: 30_000 });
  await foto(page, 'k5-elige');
  await respuesta(page).getByRole('button', { name: /^Mat/ }).tap();
  await expect(respuesta(page)).toContainText('Hola, María');
  expect(lecturas.map((l) => l.sesionId)).toEqual([null, 'c-otra']);
});

test('sin el PIN se cierra la sesión y el kiosco se acaba', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await page.route('**/auth/v1/logout**', (r) => r.fulfill({ status: 204, body: '' }));
  await encender(page);
  // Un código cualquiera no sale de la pantalla.
  await expect(page.getByText('Ese código no es tu QR de acceso.')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => sessionStorage.setItem('e2e-sin-sesion', '1'));
  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  await page.getByRole('button', { name: 'No sé el PIN' }).tap();
  await page.getByRole('dialog', { name: '¿Cerrar sesión?' }).getByRole('button', { name: 'Salir' }).tap();
  await expect(page).toHaveURL(/\/login\?destino=/);
  expect(await page.evaluate(() => localStorage.getItem('tentare-manager-kiosco'))).toBeNull();
});

test('sin sesión, una página que vuelve de la memoria del navegador con «atrás» no se queda a la vista', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-ahora', -10)] });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Ahora' })).toBeVisible({ timeout: 60_000 });
  const volver = () => page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  await page.evaluate(() => { document.body.dataset.sigue = '1'; });
  await volver();
  await page.waitForTimeout(1_000);
  await expect(page.locator('body')).toHaveAttribute('data-sigue', '1');

  await page.evaluate(() => {
    sessionStorage.setItem('e2e-sin-sesion', '1');
    Object.keys(localStorage).filter((k) => k.endsWith('-auth-token')).forEach((k) => localStorage.removeItem(k));
  });
  await volver();
  await expect(page).toHaveURL(/\/login\?destino=/, { timeout: 60_000 });
});

const kioscoPuesto = (page: Page) => page.evaluate(() => localStorage.getItem('tentare-manager-kiosco') !== null);

test('un estudio cerrado no saca a nadie del kiosco, ni se cuenta en la puerta', async ({ page }) => {
  const opciones = {
    rol: 'PROPIETARIO' as const, qrAcceso: true, bloqueado: false,
    sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'PROPIETARIO' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'PROPIETARIO' }],
  };
  await montar(page, opciones);
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  opciones.bloqueado = true;
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Pasa por recepción' })).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/manager\/hoy$/);
  await expect(page.getByText(/está cerrado/)).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveText(['Salir del kiosco']);
  await expect(page.getByRole('link')).toHaveCount(0);
  await foto(page, 'k6-cerrado');
  // Con el PIN, quien lleva el estudio ya ve lo que pasa.
  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  await page.getByRole('dialog', { name: 'Salir del kiosco' }).getByLabel('PIN').fill('0420');
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
});

test('lo que falla en el servidor no se lee en la puerta', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', qrAcceso: true });
  await page.route((u) => u.pathname === '/api/acceso/escanear', (r) => json(r, { error: 'Este estudio tiene cerrado el acceso a Tentare.' }, 402));
  await camaraQueEnsena(page, QR_E2E);
  await encender(page);
  await expect(page.getByRole('heading', { name: 'Pasa por recepción' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/acceso a Tentare/)).toHaveCount(0);
});

test('con el kiosco puesto no se llega al panel: ni con su dirección ni con «atrás»', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await page.goto('/ayuda');
  await encender(page);
  await page.evaluate(() => history.go(-2));
  await expect(page).toHaveURL(/\/manager\/kiosco$/, { timeout: 60_000 });
  for (const ruta of ['/dashboard', '/clientas', '/suscripcion']) {
    await page.goto(ruta);
    await expect(page).toHaveURL(/\/manager\/kiosco$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'Enseña tu QR' })).toBeVisible({ timeout: 60_000 });
  }
});

test('un «sin sesión» con la sesión viva no saca de la puerta: ni al escanear ni al recargar', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const opciones: Parameters<typeof montar>[1] = { rol: 'RECEPCION', clases: [ahora], qrAcceso: true };
  await montar(page, opciones);
  await sembrar(page, () => ({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', clase: detalle(ahora), asistenciaMarcada: true }));
  let falla = true;
  await page.route((u) => u.pathname === '/api/acceso/escanear', (r) => (falla ? json(r, { error: 'No autorizado' }, 401) : r.fallback()));
  await page.route('**/auth/v1/user**', (r) => json(r, { id: 'u-manager-1', aud: 'authenticated', email: 'cloe@example.com' }));
  await camaraQueEnsena(page, QR_E2E);
  await encender(page);
  await expect(page.getByRole('heading', { name: 'Pasa por recepción' })).toBeVisible({ timeout: 30_000 });
  expect(page.url()).toMatch(/\/manager\/kiosco$/);
  opciones.sesion = 'sin-sesion';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toBeVisible({ timeout: 60_000 });
  falla = false;
  await expect(respuesta(page)).toContainText('Hola, María', { timeout: 30_000 });
});

test('dos pestañas renuevan a la vez al volver de suspensión: la sesión vale y sigue el kiosco', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  const cierres: string[] = [];
  await page.route('**/auth/v1/logout**', (r) => { cierres.push(r.request().url()); return r.fulfill({ status: 204, body: '' }); });
  await encender(page);
  // Mientras esta renueva, la otra pestaña guarda la suya: la librería tira la de aquí y contesta que no hay sesión.
  await page.route('**/auth/v1/token**', async (r) => {
    const guardada = await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k)!) as Record<string, unknown>;
      const nueva = { ...s, access_token: 't-de-la-otra', refresh_token: 'r-de-la-otra', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600 };
      localStorage.setItem(k, JSON.stringify(nueva));
      return nueva;
    }, STORAGE_KEY);
    await json(r, { ...guardada, access_token: 't-de-esta', refresh_token: 'r-de-esta' });
  });
  const conLaOtra = page.waitForRequest((r) => r.url().includes('/api/gestion/sesion') && r.headers().authorization === 'Bearer t-de-la-otra');
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k)!) as Record<string, unknown>;
    localStorage.setItem(k, JSON.stringify({ ...s, expires_at: 1000 }));
    document.dispatchEvent(new Event('visibilitychange'));
  }, STORAGE_KEY);
  await conLaOtra;
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toBeVisible();
  expect(page.url()).not.toContain('/login');
  expect(await kioscoPuesto(page)).toBe(true);
  expect(cierres).toEqual([]);
});

test('«No sé el PIN» dice que sales de tu cuenta, y se puede volver al PIN sin perder nada', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  const pin = page.getByRole('dialog', { name: 'Salir del kiosco' }).getByLabel('PIN');
  await expect(pin).toBeFocused();
  await page.getByRole('button', { name: 'No sé el PIN' }).tap();
  const aviso = page.getByRole('dialog', { name: '¿Cerrar sesión?' });
  await expect(aviso.getByRole('button', { name: 'Salir de mi cuenta' })).toBeVisible();
  await aviso.getByRole('button', { name: 'Volver al PIN' }).tap();
  await expect(aviso).toBeHidden();
  expect(await kioscoPuesto(page)).toBe(true);
  await expect(pin).toBeFocused();
  await pin.fill('0420');
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toHaveCount(0);
  expect(await kioscoPuesto(page)).toBe(false);
  expect(page.url()).not.toContain('/login');
});

test('el segundo paso no se pide en la puerta: espera a quien salga con el PIN', async ({ page }) => {
  const opciones: Parameters<typeof montar>[1] = { rol: 'RECEPCION', qrAcceso: true };
  await montar(page, opciones);
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  opciones.sesion = 'doble-factor';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toContain('/verificar-acceso');
  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  await page.getByRole('dialog', { name: 'Salir del kiosco' }).getByLabel('PIN').fill('0420');
  await expect(page).toHaveURL(/\/verificar-acceso/);
});

test('encendido desde hace días, al volver a la app sigue en la puerta aunque falte el segundo paso', async ({ page }) => {
  const opciones: Parameters<typeof montar>[1] = { rol: 'RECEPCION', qrAcceso: true };
  await montar(page, opciones);
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  // La copia de la sesión caduca a los tres días.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('tentare-manager:v1:')) localStorage.removeItem(k); });
  opciones.sesion = 'doble-factor';
  const contestada = page.waitForResponse((r) => r.url().includes('/api/gestion/sesion'));
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await contestada;
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toBeVisible();
  expect(page.url()).not.toContain('/verificar-acceso');
});

test('con el PIN puesto antes de que conteste el servidor, el segundo paso se pide igual', async ({ page }) => {
  const opciones: Parameters<typeof montar>[1] = { rol: 'RECEPCION', qrAcceso: true };
  await montar(page, opciones);
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  opciones.sesion = 'doble-factor';
  const turno = Promise.withResolvers<void>();
  await page.route((u) => u.pathname === '/api/gestion/sesion', async (r) => { await turno.promise; await r.fallback(); });
  await page.reload();
  await page.getByRole('button', { name: 'Salir del kiosco' }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: 'Salir del kiosco' }).getByLabel('PIN').fill('0420');
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toHaveCount(0);
  turno.resolve();
  await expect(page).toHaveURL(/\/verificar-acceso/);
});

/** La sesión, caducada, y el servidor de sesiones sin contestar: como un iPad que amanece sin wifi. */
async function sinRedYCaducada(page: Page) {
  await page.route('**/auth/v1/**', (r) => r.abort('internetdisconnected'));
  await page.addInitScript((k) => {
    const s = JSON.parse(localStorage.getItem(k) ?? 'null') as Record<string, unknown> | null;
    if (s) localStorage.setItem(k, JSON.stringify({ ...s, expires_at: 1000 }));
  }, STORAGE_KEY);
}

// Con `loSabe` el dispositivo ya dice que no hay red: se abre al momento con la copia, y «Salir» llega con auth-js aún arrancando.
for (const loSabe of [false, true]) test(`sin red${loSabe ? ' (y el dispositivo lo sabe)' : ''} y con la sesión caducada: ni manda a entrar ni se apaga solo, y cerrar sesión la quita de verdad`, async ({ page }) => {
  test.setTimeout(240_000); // auth-js reintenta ~30 s antes de rendirse
  await montar(page, { rol: 'RECEPCION', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await encender(page);
  await sinRedYCaducada(page);
  if (loSabe) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
  await page.reload();
  // El botón y no «Enseña tu QR»: si el dispositivo sabe que no hay red, la puerta ya dice «Pasa por recepción».
  await expect(page.getByRole('button', { name: 'Salir del kiosco' })).toBeVisible({ timeout: 90_000 });
  expect(page.url()).not.toContain('/login');
  if (loSabe) await expect(page.getByText('Ahora no hay conexión.', { exact: true })).toBeVisible();
  expect(await kioscoPuesto(page)).toBe(true);
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).not.toBeNull();
  await page.evaluate(() => sessionStorage.setItem('e2e-sin-sesion', '1')); // la siembra no la vuelve a poner

  await page.getByRole('button', { name: 'Salir del kiosco' }).tap();
  await page.getByRole('button', { name: 'No sé el PIN' }).tap();
  await page.getByRole('dialog', { name: '¿Cerrar sesión?' }).getByRole('button', { name: 'Salir' }).tap();
  await expect(page).toHaveURL(/\/login\?destino=/, { timeout: 90_000 });
  // El kiosco se apaga porque ya no hay sesión: con ella guardada, bastaría volver para entrar sin PIN ni contraseña.
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
  expect(await kioscoPuesto(page)).toBe(false);
});

test('si el aviso de sesión cerrada llega con otra persona ya dentro, la suya no se cierra', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-ahora', -10)] });
  const cierres: string[] = [];
  await page.route('**/auth/v1/logout**', (r) => { cierres.push(r.request().url()); return r.fulfill({ status: 204, body: '' }); });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Ahora' })).toBeVisible({ timeout: 60_000 });
  const recargada = page.waitForEvent('load');
  // Otra pestaña cerró la de antes y ya ha entrado otra persona; el aviso (auth-js lo reparte así) llega ahora.
  await page.evaluate((k) => {
    sessionStorage.setItem('e2e-sin-sesion', '1');
    const s = JSON.parse(localStorage.getItem(k)!) as { user: object };
    localStorage.setItem(k, JSON.stringify({ ...s, access_token: 't-otra', user: { ...s.user, id: 'u-otra' } }));
    new BroadcastChannel(k).postMessage({ event: 'SIGNED_OUT', session: null });
  }, STORAGE_KEY);
  await recargada;
  expect(await page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? 'null') as { user: { id: string } } | null)?.user.id, STORAGE_KEY)).toBe('u-otra');
  expect(cierres).toEqual([]);
});

test('la cámara vuelve sola: si se corta, si al principio no la dejan y al volver a la app', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', qrAcceso: true });
  await sembrar(page, () => ({}));
  await camaraQueEnsena(page, 'https://example.com/clases');
  await page.addInitScript(() => {
    const w = window as unknown as { __veces: number; __negada: boolean; __pistas: MediaStreamTrack[] };
    Object.assign(w, { __veces: 0, __negada: false, __pistas: [] });
    const de = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      w.__veces++;
      if (w.__negada) throw new DOMException('no', 'NotAllowedError');
      const s = await de(c);
      w.__pistas.push(...s.getTracks());
      return s;
    };
  });
  const veces = () => page.evaluate(() => (window as unknown as { __veces: number }).__veces);
  const encendidas = () => page.evaluate(() => (window as unknown as { __pistas: MediaStreamTrack[] }).__pistas.filter((p) => p.readyState === 'live').length);
  const marco = page.locator('.gm-visor-marco');
  await encender(page);
  await expect(marco).toBeVisible({ timeout: 30_000 });

  // Se corta sin permiso para volver: lo dice, y en cuanto se puede está otra vez.
  const antes = await veces();
  await page.evaluate(() => {
    const w = window as unknown as { __negada: boolean; __pistas: MediaStreamTrack[] };
    w.__negada = true;
    w.__pistas.at(-1)!.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByRole('heading', { name: 'Pasa por recepción' })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { __negada: boolean }).__negada = false; });
  await expect(marco).toBeVisible({ timeout: 20_000 });
  expect(await veces()).toBeGreaterThan(antes + 1);

  // Al volver a la app se enciende de nuevo, y la de antes se apaga.
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await expect(marco).toBeVisible();
  await expect.poll(encendidas).toBe(1);
});

test('el instructor no tiene kiosco; el equipo, solo si el estudio usa el QR', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR', qrAcceso: true });
  await page.goto('/manager/mas');
  await expect(page.getByRole('link', { name: 'Fichar' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Modo kiosco' })).toHaveCount(0);
  await page.goto('/manager/kiosco');
  await expect(page).toHaveURL(/\/manager\/hoy$/, { timeout: 60_000 });

  await montar(page, { rol: 'RECEPCION', qrAcceso: false });
  await page.goto('/manager/mas');
  await expect(page.getByRole('link', { name: 'Membresías', exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Modo kiosco' })).toHaveCount(0);
  await page.goto('/manager/kiosco');
  await expect(page.getByText('El control de acceso con QR está desactivado')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Empezar' })).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);

  // La propietaria lo encuentra en «Más», en Configuración y buscándolo, y lo activa sin salir de ahí.
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: false });
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { clientes: [] }));
  await page.goto('/manager/ajustes');
  await expect(page.getByRole('link', { name: 'Modo kiosco' })).toBeVisible({ timeout: 60_000 });
  await page.goto('/manager/buscar');
  await page.getByRole('searchbox', { name: 'Buscar' }).fill('pin', { timeout: 60_000 });
  await page.getByRole('link', { name: 'Modo kiosco' }).tap();
  await page.getByRole('switch', { name: 'Control de acceso con QR' }).tap();
  await expect(page.getByRole('heading', { name: 'Inventa un PIN para salir' })).toBeVisible();
  await expect(page.getByLabel('PIN de 4 cifras para salir')).toBeVisible();
  await cabeDeLado(page, 'encender el kiosco');
});
