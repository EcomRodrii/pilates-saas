import { test, expect, type Page } from '@playwright/test';

// La vista previa de «Reservas» del panel es la página de verdad en un iframe. Con una sesión de cliente en
// ese navegador, resolverla llamaba a `/api/public/session`, que puede vincular una ficha. Datos ficticios.

test.use({ timezoneId: 'Europe/Madrid' });
test.setTimeout(180_000);

const S = 'studio-test';
const SOCIO_ID = 'socio-e2e-p3';
const MOVIL = { width: 390, height: 844 };
const AHORA = '2026-08-12T08:00:00+02:00';

function fx(opc: { ventana: number }) {
  const ses = (id: string, dia: string, h: string) => ({
    id, studioId: S, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1',
    inicio: `2026-08-${dia}T${h}:00:00+02:00`, fin: `2026-08-${dia}T${h}:50:00+02:00`, aforoMaximo: 10, cancelada: false,
  });
  const reservas = [
    { id: 'res-1', studioId: S, socioId: SOCIO_ID, sesionId: 'ses-10', estado: 'CONFIRMADA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: '2026-08-01T09:00:00Z' },
    // Plaza ofrecida hasta las 08:30 de hoy (hora del estudio).
    { id: 'res-2', studioId: S, socioId: SOCIO_ID, sesionId: 'ses-20', estado: 'LISTA_ESPERA', spotId: null, posicionEspera: 1, ofertaExpiraEn: '2026-08-12T08:30:00+02:00', checkInEn: null, creadoEn: '2026-08-02T09:00:00Z' },
  ];
  return {
    studio: {
      id: S, nombre: 'Estudio Alma', slug: 'tentare', ciudad: 'Marbella', direccion: 'Calle Larios 1',
      email: 'hola@example.com', telefono: '+34 600 111 222', cancelacionVentanaHoras: opc.ventana,
      colorPrimario: '#2C352C',
    },
    tiposClase: [{ id: 'tc-r', studioId: S, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }],
    salas: [{ id: 'sala-1', studioId: S, nombre: 'Sala Reformer', capacidad: 10 }],
    instructores: [{ id: 'ins-1', studioId: S, nombre: 'Marta Vidal', rol: 'INSTRUCTOR', activo: true }],
    spots: [], planesTarifa: [],
    sesiones: [ses('ses-10', '12', '10'), ses('ses-20', '12', '18')],
    videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [],
    challengeDefinitions: [], citasServicios: [], citasDisponibilidad: [],
    // Las de la socia van TAMBIÉN en el aforo, con el mismo id (lib/studio-context.tsx).
    aforoReservas: reservas.map(r => ({ id: r.id, sesion_id: r.sesionId, estado: r.estado })),
    socia: {
      socio: {
        id: SOCIO_ID, studioId: S, nombre: 'Cliente', apellidos: 'Prueba', email: 'socia-p3@example.com',
        aceptacionContrato: { aceptadoEn: '2026-01-01T00:00:00Z', versionTexto: 'x', ip: null },
      },
      reservas, plazasFijas: [], recibos: [], suscripciones: [],
    },
  };
}

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });

async function montar(page: Page, opc: { ventana: number; query?: string; enIframe?: boolean; vencida?: boolean }) {
  // Nada sale del Mac: lo que no es local se corta. Va el primero, así los mocks de después mandan sobre él,
  // y las peticiones a Tentare (con su token) siguen llegando a sus mocks.
  await page.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => r.abort());
  await page.setViewportSize(MOVIL);
  await page.clock.install({ time: new Date(AHORA) });
  const f = fx(opc);
  // La red de seguridad PRIMERO: la ruta registrada después gana.
  await page.route('**/api/**', (r) => r.fulfill(json({})));
  await page.route('**/rest/v1/**', (r) => r.fulfill({ ...json({ id: S }), headers: { 'access-control-allow-origin': '*' } }));
  await page.route('**/api/theme**', (r) => r.fulfill(json({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 })));
  const catalogo = { conSesion: 0, sinSesion: 0 };
  await page.route('**/api/public/studio-data', (r) => {
    const conSesion = !!r.request().headers().authorization;
    catalogo[conSesion ? 'conSesion' : 'sinSesion'] += 1;
    return r.fulfill(json(conSesion ? f : { ...f, socia: null }));
  });
  await page.route('**/api/public/aforo**', (r) => r.fulfill(json({ sesionIds: f.sesiones.map(s => s.id), aforoReservas: f.aforoReservas })));
  await page.addInitScript(vencida => {
    const inicial = JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: vencida ? 1 : 4102444800, expires_in: vencida ? 0 : 999999999, token_type: 'bearer',
      user: { id: 'auth-e2e', email: 'socia-p3@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    });
    localStorage.setItem('sb-portal-auth', inicial);
    document.cookie = 'preview-test=estable; Path=/';
    const w = window as unknown as { __sesionInicial: string; __mutacionesSesion: string[] };
    w.__sesionInicial = inicial; w.__mutacionesSesion = [];
    for (const metodo of ['setItem', 'removeItem', 'clear'] as const) {
      const original = Storage.prototype[metodo];
      Storage.prototype[metodo] = function (...args: string[]) {
        if (metodo === 'clear' || /^(sb-portal|ps_portal_socia)/.test(args[0])) w.__mutacionesSesion.push(`${this === localStorage ? 'local' : 'session'}:${metodo}:${args[0] ?? ''}`);
        return Reflect.apply(original, this, args);
      };
    }
  }, !!opc.vencida);
  const pedidos = { sesion: 0, refresh: 0, escrituras: [] as string[], conToken: [] as string[] };
  await page.route((u) => u.pathname === '/auth/v1/token', r => {
    pedidos.refresh++;
    return r.fulfill({ ...json({ access_token: 'e2e-fake-token-nuevo', refresh_token: 'e2e-fake-refresh-nuevo', expires_in: 3600, expires_at: 4102444800, token_type: 'bearer', user: { id: 'auth-e2e', email: 'socia-p3@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }), headers: { 'access-control-allow-origin': '*' } });
  });
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if ((p.startsWith('/api/') || p.startsWith('/rest/v1/')) && r.headers().authorization?.includes('e2e-fake-token')) pedidos.conToken.push(p);
  });
  await page.route((u) => u.pathname === '/api/public/session', (r) => { pedidos.sesion += 1; return r.fulfill(json({ socioId: SOCIO_ID, nombre: 'Cliente Prueba', email: 'socia-p3@example.com' })); });
  // Todo POST/PUT/PATCH/DELETE que salga de la página, salvo las dos lecturas que van por POST.
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && r.method() !== 'OPTIONS' && r.method() !== 'HEAD' && p !== '/api/public/studio-data' && p !== '/api/public/racha' && !p.startsWith('/__next') && ['localhost', '127.0.0.1'].includes(new URL(r.url()).hostname)) pedidos.escrituras.push(`${r.method()} ${p}`);
  });
  const destino = `/reservar/tentare?tab=clases${opc.query ?? ''}`;
  if (opc.enIframe) {
    // Como el editor del panel: la página de verdad dentro de un iframe del mismo origen.
    await page.route((u) => u.pathname === '/anfitrion-e2e', (r) => r.fulfill({ contentType: 'text/html', body: `<iframe title="Vista previa" src="${destino}" style="width:390px;height:844px;border:0"></iframe>` }));
    await page.goto('/anfitrion-e2e');
  } else await page.goto(destino);
  const marco = opc.enIframe ? page.frameLocator('iframe[title="Vista previa"]') : page;
  await marco.locator('.reserva-slot-row').first().waitFor({ timeout: 150_000 });
  await page.waitForTimeout(900);
  return { pedidos, catalogo, marco };
}

test('en la vista previa, con sesión de cliente válida, no se resuelve la sesión ni se escribe nada', async ({ page }) => {
  const { pedidos } = await montar(page, { ventana: 0, query: '&vista-previa=1', enIframe: true });
  expect(pedidos.sesion).toBe(0);
  expect(pedidos.escrituras).toEqual([]);
  // La sesión del navegador sigue ahí: no se cierra a nadie.
  expect(await page.evaluate(() => localStorage.getItem('sb-portal-auth'))).toContain('e2e-fake-token');
});

test('CONTROL: fuera de la vista previa la sesión se resuelve como siempre', async ({ page }) => {
  const { pedidos } = await montar(page, { ventana: 0 });
  await expect.poll(() => pedidos.sesion).toBeGreaterThan(0);
});

test('iframe real de la vista previa: sin datos de la clienta y los clics no escriben nada', async ({ page }) => {
  const { pedidos, catalogo, marco } = await montar(page, { ventana: 0, query: '&vista-previa=1', enIframe: true });
  expect(catalogo.conSesion).toBe(0);
  expect(catalogo.sinSesion).toBeGreaterThan(0);
  await expect(marco.locator('body')).not.toContainText('socia-p3@example.com');
  expect(pedidos.conToken).toEqual([]);
  await marco.locator('.reserva-slot-row').first().click();
  const reservar = marco.getByRole('button', { name: /^(Reservar|Continuar|Apuntarme)/ }).first();
  await expect(reservar).toBeVisible();
  // Con el reloj simulado, la animación de la hoja no avanza sola.
  await page.clock.runFor(2_000);
  // `force`: la comprobación de «estable» espera fotogramas que el reloj simulado no da.
  await reservar.click({ force: true });
  await page.clock.runFor(2_000);
  await page.waitForTimeout(1_000);
  // Ni una petición de la página ni de su iframe lleva la sesión de la clienta.
  expect(pedidos.conToken).toEqual([]);
  expect(pedidos.sesion).toBe(0);
  expect(pedidos.escrituras).toEqual([]);
});

test('CONTROL: fuera de la vista previa el catálogo se pide con la sesión de la clienta', async ({ page }) => {
  const { catalogo, pedidos } = await montar(page, { ventana: 0 });
  await expect.poll(() => catalogo.conSesion).toBeGreaterThan(0);
  expect(pedidos.conToken).toContain('/api/public/studio-data');
});

test('sesión vencida en iframe preview: sin refresh, token, escrituras ni cambios de almacenamiento o cookies', async ({ page }) => {
  const { pedidos, catalogo, marco } = await montar(page, { ventana: 0, query: '&vista-previa=1', enIframe: true, vencida: true });
  await page.clock.runFor(65_000);
  expect(catalogo.sinSesion).toBeGreaterThan(0);
  expect(catalogo.conSesion).toBe(0);
  expect(pedidos.sesion).toBe(0);
  expect(pedidos.refresh).toBe(0);
  expect(pedidos.conToken).toEqual([]);
  expect(pedidos.escrituras).toEqual([]);
  const almacen = await marco.locator('html').evaluate(() => {
    const w = window as unknown as { __sesionInicial: string; __mutacionesSesion: string[] };
    return { intacta: localStorage.getItem('sb-portal-auth') === w.__sesionInicial, mutaciones: w.__mutacionesSesion, cookie: document.cookie };
  });
  expect(almacen).toEqual({ intacta: true, mutaciones: [], cookie: 'preview-test=estable' });
});

test('CONTROL: sesión vencida fuera del preview renueva y resuelve la ficha con el SDK real', async ({ page }) => {
  const { pedidos, catalogo } = await montar(page, { ventana: 0, vencida: true });
  await expect.poll(() => pedidos.refresh).toBeGreaterThan(0);
  await expect.poll(() => pedidos.sesion).toBeGreaterThan(0);
  await expect.poll(() => catalogo.conSesion).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.getItem('sb-portal-auth'))).toContain('e2e-fake-token-nuevo');
});
