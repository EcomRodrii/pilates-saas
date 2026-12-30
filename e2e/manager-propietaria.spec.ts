import { test, expect } from '@playwright/test';
import { capacidades, clase, json, montar, STUDIO } from './manager-sembrado';

// Tentare Manager de quien lleva el estudio: el dinero solo lo ve la propietaria; el equipo, también la gerencia;
// recepción e instructor siguen como estaban. La cerradura de verdad está en el servidor (la prueba
// `ruta-negocio-contrato.test.ts`): aquí se mira que la pantalla no pida ni enseñe lo que no toca.

const cifra = (page: import('@playwright/test').Page, que: string) =>
  page.getByTestId('resumen-dia').locator('div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${que}$`) }) }).locator('dd');

test('la propietaria ve el dinero en Hoy y, al tocarlo, Cobros', async ({ page }) => {
  const { registro } = await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/);
  await expect(cifra(page, 'Te deben')).toHaveText(/^97\s€$/);
  await cifra(page, 'Este mes').getByRole('link').click();
  await expect(page).toHaveURL(/\/manager\/cobros$/);
  await expect(page.getByText('20 % más que el mes pasado a estas alturas')).toBeVisible();

  await page.getByRole('button', { name: /Laura Mena/ }).click();
  const hoja = page.getByRole('dialog', { name: 'Laura Mena' });
  await expect(hoja).toContainText('Cuota mensual');
  await expect(hoja).toContainText('Devuelto por el banco');
  await hoja.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Cobrado', exact: true }).click();
  await expect(page.getByText('Carmen Rey')).toBeVisible();
  expect(registro.sinSembrar).toEqual([]);
});

test('el título deja saltar entre las secciones del estudio, y lo cobrado de Informes abre Cobros', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await page.goto('/manager/informes');
  await page.getByRole('link', { name: 'Cobrado este mes' }).click();
  await expect(page).toHaveURL(/\/manager\/cobros$/);
  // Cobros es una pestaña de la barra: no lleva «Atrás» propio.
  await page.goBack();
  await expect(page).toHaveURL(/\/manager\/informes$/);
  await page.goto('/manager/equipo');
  await page.getByRole('button', { name: 'Equipo', exact: true }).click();
  const salto = page.getByRole('dialog', { name: 'Cambiar de sección' });
  await expect(salto.getByRole('listitem')).toHaveText(['Equipo', 'Membresías', 'Informes', 'Configuración']);
  await salto.getByRole('link', { name: 'Informes' }).click();
  await expect(page).toHaveURL(/\/manager\/informes$/);
  await expect(page.getByText('75 %', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: /últimos 30 días/ })).toBeAttached();
});

test('cubrir una clase: se elige, se confirma y sale de la lista', async ({ page }) => {
  const manana = clase('c-manana', 24 * 60);
  const { registro } = await montar(page, {
    marcoApagado: true, rol: 'MANAGER', clases: [manana],
    porCubrir: [{ id: 'su1', estado: 'buscando', sesion_id: 'c-manana', sesiones: { inicio: manana.inicio, cancelada: false }, ranking: [{ instructor_id: 'm2', nombre: 'Noa Prieto', motivos: [] }] }],
  });
  await page.goto('/manager/equipo');
  await page.getByRole('region', { name: 'Por cubrir' }).getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: /Noa Prieto/ }).click();
  expect(registro.sustituciones).toEqual([]);
  await page.getByRole('dialog', { name: '¿La da Noa Prieto?' }).getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('region', { name: 'Por cubrir' })).toHaveCount(0);
  expect(registro.sustituciones).toEqual([{ action: 'confirmar', sustitucionId: 'su1', instructorId: 'm2' }]);
  // Quien ya no está no sale.
  await expect(page.getByText('Antigua Pérez')).toHaveCount(0);
});

test('cubrir una clase: quien ha dicho que no no se ofrece, y si se corta no se afirma que no se ha hecho', async ({ page }) => {
  const manana = clase('c-manana', 24 * 60);
  await montar(page, {
    marcoApagado: true, rol: 'MANAGER', clases: [manana],
    porCubrir: [{
      id: 'su1', estado: 'pendiente_aprobacion', sesion_id: 'c-manana', sesiones: { inicio: manana.inicio, cancelada: false },
      ranking: [{ instructor_id: 'm2', nombre: 'Noa Prieto', motivos: [] }, { instructor_id: 'm1', nombre: 'Ana Ferrer', motivos: [] }],
      sustitucion_contactos: [{ instructor_id: 'm2', canal: 'push', estado: 'rechazado', enviado_en: '2026-01-01T10:00:00Z', respondido_en: '2026-01-01T10:05:00Z' }],
    }],
  });
  await page.route((u) => u.pathname === '/api/sustituciones', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.fallback()));
  await page.goto('/manager/equipo');
  const porCubrir = page.getByRole('region', { name: 'Por cubrir' });
  await porCubrir.getByRole('button').click();
  const hoja = page.getByRole('dialog');
  await expect(hoja).toContainText('Noa Prieto ya ha dicho que no puede');
  await expect(hoja.getByRole('button', { name: /Noa Prieto/ })).toHaveCount(0);
  await hoja.getByRole('button', { name: /Ana Ferrer/ }).click();
  await page.getByRole('dialog', { name: '¿La da Ana Ferrer?' }).getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'antes de saber si se ha confirmado' })).toBeVisible();
  await expect(porCubrir).toBeVisible();
});

test('al volver a la app, el dinero se vuelve a leer', async ({ page }) => {
  const { registro } = await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await page.goto('/manager/cobros');
  await expect(page.getByText('20 % más que el mes pasado a estas alturas')).toBeVisible();
  const antes = registro.llamadas.filter((l) => l === 'negocio:cobros').length;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => registro.llamadas.filter((l) => l === 'negocio:cobros').length).toBeGreaterThan(antes);
});

test('«Para decidir»: lo que espera, y lleva a su pantalla', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', decidir: [
    { id: 'recibosFallidos', n: 2, texto: '2 cobros que no han salido', href: '/cobros?tab=deudas' },
    { id: 'reservasPorAprobar', n: 1, texto: '1 reserva espera tu visto bueno', href: null },
  ] });
  await page.goto('/manager/hoy');
  const caja = page.getByRole('region', { name: 'Para decidir' });
  await expect(caja.getByRole('link', { name: '1 reserva espera tu visto bueno' })).toHaveAttribute('href', '/manager/por-aprobar');
  // Los que no han salido se cobran en su pestaña de Cobros, no en el resumen.
  await expect(caja.getByRole('link', { name: '2 cobros que no han salido' })).toHaveAttribute('href', '/cobros?tab=deudas');
});

test('la gerencia lleva el equipo, pero no ve ni pide el dinero', async ({ page }) => {
  const { registro } = await montar(page, { marcoApagado: true, rol: 'MANAGER' });
  await page.goto('/manager/mas');
  await expect(page.getByRole('link', { name: 'Equipo', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Informes', exact: true })).toHaveCount(0);
  await page.goto('/manager/cobros');
  await expect(page).toHaveURL(/\/manager\/hoy$/);
  await expect(page.getByTestId('resumen-dia')).toBeVisible();
  await expect(page.getByText('Te deben')).toHaveCount(0);
  expect(registro.llamadas.filter((l) => l.startsWith('negocio'))).toEqual([]);
});

for (const rol of ['RECEPCION', 'INSTRUCTOR'] as const) {
  test(`${rol}: ni dinero, ni equipo, ni «Para decidir»`, async ({ page }) => {
    const { registro } = await montar(page, { marcoApagado: true, rol, decidir: [{ id: 'recibosFallidos', n: 2, texto: '2 cobros que no han salido', href: '/cobros' }] });
    await page.goto('/manager/mas');
    await expect(page.getByRole('navigation', { name: 'Secciones' }).first()).toBeVisible();
    // Recepción cobra: su barra ofrece «Cobros», que es quién debe.
    await expect(page.getByRole('link', { name: rol === 'RECEPCION' ? /^(Equipo|Informes)$/ : /^(Equipo|Informes|Cobros)$/ })).toHaveCount(0);
    for (const ruta of ['cobros', 'informes', 'equipo', 'equipo/m1', ...(rol === 'INSTRUCTOR' ? ['membresias'] : [])]) {
      await page.goto(`/manager/${ruta}`);
      // Recepción sí cobra: su «Cobros» es quién debe, en la pantalla del panel.
      await expect(page).toHaveURL(rol === 'RECEPCION' && ruta === 'cobros' ? /\/cobros\?tab=deudas$/ : /\/manager\/hoy$/);
    }
    await expect(page.getByText('2 cobros que no han salido')).toHaveCount(0);
    expect(registro.llamadas.filter((l) => l.startsWith('negocio'))).toEqual([]);
  });
}

for (const [rol, destino] of [
  ['PROPIETARIO', '/studio/studio-centro/access_account/reactivate'], ['MANAGER', '/suscripcion'], ['RECEPCION', '/suscripcion'], ['INSTRUCTOR', '/suscripcion'],
] as const) {
  test(`estudio sin pagar: Manager se cierra igual que el panel (${rol})`, async ({ page }) => {
    await montar(page, { marcoApagado: true, rol, bloqueado: true });
    // Lo que hay al otro lado tiene sus pruebas (`suscripcion-reactivar.spec.ts`): aquí, solo a dónde va.
    await page.route((u) => u.pathname === destino, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Fuera</title>' }));
    await page.goto('/manager/agenda');
    await page.waitForURL((u) => u.pathname === destino);
    // Sin la sesión guardada, tampoco se abre después sin red.
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentare-manager:') && k.endsWith(':sesion')))).toEqual([]);
  });
}

/** Volver a la app, como al traerla de detrás en el móvil. */
const volver = (page: import('@playwright/test').Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const DOS_ESTUDIOS = (rol: string) => [{ id: STUDIO, nombre: 'Pilates Centro', rol }, { id: 'studio-norte', nombre: 'Pilates Norte', rol }];

for (const rol of ['PROPIETARIO', 'RECEPCION'] as const) {
  test(`un estudio cerrado no impide seguir en el otro (${rol})`, async ({ page }) => {
    const { registro } = await montar(page, { marcoApagado: true, rol, sedes: DOS_ESTUDIOS(rol) });
    // El servidor contesta según la sede guardada: Centro está cerrado; Norte, al día.
    const activa = () => (registro.sedeGuardada.length ? 'studio-norte' : STUDIO);
    await page.route((u) => u.pathname === '/api/billing/status', (r) => json(r, { bloqueado: activa() === STUDIO, esPropietaria: rol === 'PROPIETARIO', estudioId: activa() }));
    await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => json(r, {
      rol, studioId: activa(), slug: activa(), estudio: activa() === STUDIO ? 'Pilates Centro' : 'Pilates Norte', nombre: 'Cloe Martín', qrAcceso: false,
      // Sin las cifras de dinero: las sembradas son de Centro.
      capacidades: { ...capacidades(rol), negocio: false },
    }));
    await page.goto('/manager/agenda');
    await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toHaveCount(0);
    await expect(page.getByRole('link')).toHaveText([rol === 'PROPIETARIO' ? 'Volver a abrirlo' : 'Ver por qué']);

    await page.getByRole('button', { name: 'Ir a Pilates Norte' }).click();
    await expect(page).toHaveURL(/\/manager\/hoy$/);
    // La portada de cada uno: recepción abre en sus llegadas, sin las cifras del día.
    await expect(page.getByRole('heading', { name: rol === 'RECEPCION' ? 'Llegadas' : 'Hoy', level: 1 })).toBeVisible();
    await expect(page.getByTestId('resumen-dia')).toHaveCount(rol === 'RECEPCION' ? 0 : 1);
    await expect(page.getByText('está cerrado en Tentare')).toHaveCount(0);
  });
}

test('en la app de iPhone se dice que está cerrado, sin ofrecer pagar; al estar al día, se abre solo', async ({ page }) => {
  // Apple no deja vender ni invitar a comprar fuera: `lib/app-manager/reglas.ts`.
  await page.addInitScript(() => {
    const ua = `${navigator.userAgent} TentareManager`;
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua });
  });
  const opciones = { marcoApagado: true, rol: 'PROPIETARIO' as const, bloqueado: true };
  await montar(page, opciones);
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
  await expect(page.getByText('tus datos siguen guardados')).toBeVisible();
  // La única salida es «Ajustes»: borrar la cuenta tiene que poderse siempre.
  await expect(page.getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Ajustes' })).toHaveAttribute('href', '/configuracion');
  await expect(page.locator('main')).not.toContainText(/pag|plan|precio|suscrip|€/i);

  // Un fallo de paso no lo abre ni lo cambia; que el servidor no sepa si paga, tampoco.
  const fallo = page.waitForResponse((r) => r.url().includes('/api/billing/status') && r.status() === 500);
  await page.route((u) => u.pathname === '/api/billing/status', (r) => r.fulfill({ status: 500, json: { error: 'x' } }), { times: 1 });
  await volver(page);
  await fallo;
  const sinSaber = page.waitForResponse(async (r) => r.url().includes('/api/billing/status') && (await r.json()).sinDecidir === true, { timeout: 15_000 });
  await page.route((u) => u.pathname === '/api/billing/status', (r) => json(r, { bloqueado: false, sinDecidir: true, esPropietaria: true, estudioId: STUDIO }), { times: 1 });
  await volver(page);
  await sinSaber;
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();

  // El pago se confirma después de volver: sin tocar nada, se abre.
  opciones.bloqueado = false;
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/, { timeout: 15_000 });
});

test('Configuración: lo legal, y pedir que se borre la cuenta', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  const pedidas: unknown[] = [];
  let estado = 502;
  await page.route((u) => u.pathname === '/api/soporte', (r) => {
    pedidas.push(r.request().postDataJSON());
    return json(r, estado === 200 ? { ok: true } : { error: 'x' }, estado);
  });
  await page.goto('/manager/mas');
  await page.getByRole('link', { name: 'Configuración' }).click();
  await expect(page).toHaveURL(/\/manager\/ajustes$/);
  await expect(page.getByRole('link', { name: 'Política de privacidad' })).toHaveAttribute('href', '/privacidad');
  await expect(page.getByRole('link', { name: 'Condiciones' })).toHaveAttribute('href', '/terminos');
  await expect(page.getByRole('link', { name: 'Soporte' })).toHaveAttribute('href', '/soporte');
  // Face ID es de la app: en el navegador están lo del estudio y los avisos de este dispositivo.
  await expect(page.getByRole('switch', { name: 'Control de acceso con QR' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Avisos en este dispositivo' })).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(2);

  const pedir = async () => {
    await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
    await page.getByRole('dialog', { name: '¿Borrar tu cuenta?' }).getByRole('button', { name: 'Pedir el borrado' }).click();
  };
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await page.getByRole('dialog', { name: '¿Borrar tu cuenta?' }).getByRole('button', { name: 'Cancelar' }).click();
  expect(pedidas).toEqual([]);

  // Si no ha llegado a nadie no se dice que sí.
  await pedir();
  await expect(page.getByText('No se ha podido enviar')).toBeVisible();
  estado = 200;
  await pedir();
  await expect(page.getByText('Petición enviada')).toBeVisible();
  await expect(page.getByText('No se ha podido enviar')).toHaveCount(0);
  expect(pedidas).toHaveLength(2);
  expect(pedidas[1]).toMatchObject({ tipo: 'BAJA' });
});

test('cerrado no pide dinero, clases ni personas; quien se queda abierto se cierra al volver', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const opciones = { marcoApagado: true, rol: 'PROPIETARIO' as const, bloqueado: false, sedes: DOS_ESTUDIOS('PROPIETARIO') };
  const { registro } = await montar(page, opciones);
  await page.goto('/manager/hoy');
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/);
  opciones.bloqueado = true;
  await page.clock.fastForward(61 * 60_000);
  await volver(page);
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
  await expect(page.getByTestId('resumen-dia')).toHaveCount(0);

  await page.waitForLoadState('networkidle');
  const hasta = registro.llamadas.length;
  await volver(page);
  await expect.poll(() => registro.llamadas.slice(hasta)).toContain('billing');
  expect(registro.llamadas.slice(hasta).filter((l) => l !== 'billing' && l !== 'sesion')).toEqual([]);
});

test('si el servidor contesta que está cerrado, se dice ya, sin esperar a la siguiente comprobación', async ({ page }) => {
  const opciones = { marcoApagado: true, rol: 'PROPIETARIO' as const, bloqueado: false, sedes: DOS_ESTUDIOS('PROPIETARIO') };
  await montar(page, opciones);
  await page.goto('/manager/hoy');
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/);
  opciones.bloqueado = true;
  await page.route((u) => u.pathname === '/api/gestion/negocio', (r) => json(r, { error: 'x', code: 'PANEL_CERRADO' }, 402));
  await cifra(page, 'Cobrado hoy').getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
});

test('la respuesta de otra sede no cierra la que se ve', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', sedes: DOS_ESTUDIOS('PROPIETARIO') });
  let preguntas = 0;
  await page.route((u) => u.pathname === '/api/billing/status', (r) => { preguntas++; return json(r, { bloqueado: true, esPropietaria: true, estudioId: 'studio-norte' }); });
  await page.goto('/manager/hoy');
  // Si vuelve a preguntar es que ha descartado la primera.
  await expect.poll(() => preguntas, { timeout: 15_000 }).toBeGreaterThan(1);
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/);
  await expect(page.getByText('está cerrado en Tentare')).toHaveCount(0);
});

test('sin poder leer sus estudios, no se le manda fuera: puede tener otro abierto', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', bloqueado: true });
  await page.route('**/rest/v1/rpc/mis_estudios**', (r) => json(r, { message: 'x' }, 500));
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Pilates Centro está cerrado en Tentare' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver a abrirlo' })).toHaveAttribute('href', `/studio/${STUDIO}/access_account/reactivate`);
});

test('si no se puede saber si está al día, no se cierra', async ({ page }) => {
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO' });
  await page.route((u) => u.pathname === '/api/billing/status', (r) => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.goto('/manager/hoy');
  await expect(cifra(page, 'Cobrado hoy')).toHaveText(/^128\s€$/);
  await expect(page).toHaveURL(/\/manager\/hoy$/);
});
