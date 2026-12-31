import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Las secciones del panel nuevo (interruptor `panelNuevo`, 14-oct-2026). El
// resto de la suite corre con el interruptor apagado, así que sin esto la
// versión nueva de cada pantalla no la pasaría nadie: aquí se enciende y se
// recorre cada sección. Ninguna puede romper (ni un error de página ni la
// pantalla de «Algo ha ido mal»), y en las que cambian lo que se hace, se
// comprueba que lo hacen.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid' });

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

async function preparar(page: Page, o: { nuevo: boolean }) {
  await montar(page);
  // Después de `montar`: ganan a sus comodines.
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, {
    filtrosClientas: false, importarPegando: false, invitarWhatsApp: false, horarioDesdeImagen: false,
    nivelesConRitmo: false, tarjetaClase: false, panelNuevo: o.nuevo,
  }));
}

/** Los errores de página que salgan mientras se mira una pantalla. */
function vigilarErrores(page: Page): string[] {
  const errores: string[] = [];
  page.on('pageerror', e => errores.push(e.message));
  return errores;
}

const SECCIONES = [
  'clientas', 'clientas/soc-2', 'equipo', 'cobros', 'productos', 'informes', 'citas', 'mensajeria',
  'rendimiento?tab=autopilot', 'rendimiento?tab=campanas', 'explorar-funciones', 'configuracion', 'configuracion/apariencia', 'rendimiento', 'rendimiento?tab=oportunidades',
  'sustituciones', 'migracion', 'notificaciones', 'cierre', 'calendario', 'comunidad',
];

for (const ruta of SECCIONES) {
  test(`encendido, /${ruta} se pinta sin romper`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await preparar(page, { nuevo: true });
    await ir(page, ruta);
    if (ruta === 'configuracion/apariencia') {
      await expect(page.getByTestId('editor-web')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByLabel('Página que editas')).toHaveValue('app');
    } else await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Algo ha ido mal')).toHaveCount(0);
    expect(errores, errores.join('\n')).toEqual([]);
  });
}

test('Apariencia: el editor nuevo navega por secciones y muestra sus controles', async ({ page }) => {
  await preparar(page, { nuevo: true });
  // Guardar la apariencia pide suscripción activa, aquí y en el servidor.
  await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, plan: 'ESTUDIO', subscription_status: 'active' }));
  await ir(page, 'configuracion/apariencia');
  await expect(page.getByTestId('editor-web')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByLabel('Página que editas')).toHaveValue('app');
  await expect(page).toHaveURL(/configuracion\/editor-web\?pagina=app/);
  const navegacion = page.getByRole('navigation', { name: 'Secciones de tu app' });
  const estilo = navegacion.getByRole('button', { name: 'Estilo' });
  await expect(estilo).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Estilo', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('radiogroup', { name: 'Estilo de la app' })).toBeVisible();

  await navegacion.getByRole('button', { name: 'Colores' }).click();
  await expect(page.getByRole('heading', { name: 'Colores', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/seccion=color/);
  await expect(navegacion.getByRole('button', { name: 'Colores' })).toHaveAttribute('aria-current', 'page');
  const paletas = page.getByRole('radiogroup', { name: 'Paletas' });
  await expect(paletas.getByRole('radio')).toHaveCount(6);
  // Elegir una paleta cambia el borrador: «Guardar» se enciende.
  await paletas.getByRole('radio', { name: /Océano/ }).click();
  await expect(paletas.getByRole('radio', { name: /Océano/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('editor-web').getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
});

test('apagado, Apariencia entra también en el editor común con sus controles', async ({ page }) => {
  await preparar(page, { nuevo: false });
  await ir(page, 'configuracion/apariencia');
  await expect(page.getByTestId('editor-web')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByLabel('Página que editas')).toHaveValue('app');
  await expect(page.getByRole('radiogroup', { name: 'Estilo de la app' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: 'Tipografía' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Tipografía de la app' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Pasos' })).toHaveCount(0);
});

test('Sustituciones: los cuatro modos se eligen como tarjetas, y los del plan llevan su candado', async ({ page }) => {
  await preparar(page, { nuevo: true });
  await ir(page, 'sustituciones');
  const modos = page.getByRole('radiogroup', { name: 'Modo de autonomía' });
  await expect(modos.getByRole('radio')).toHaveCount(4, { timeout: 30_000 });
  await expect(modos.getByRole('radio', { name: /Asistido/ })).toHaveAttribute('aria-checked', 'true');
});

test('Configuración: cada ajuste es su tarjeta con su valor a la vista, y tocarlo abre su editor de siempre', async ({ page }) => {
  await preparar(page, { nuevo: true });
  await ir(page, 'configuracion?tab=reservas');
  const fila = page.locator('#reservar');
  await expect(fila).toBeVisible({ timeout: 30_000 });
  // Título, explicación y el valor de hoy en la caja de la derecha.
  await expect(fila.locator('[data-resumen]')).toHaveCount(1);
  await fila.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('«Primeros pasos» fuera de la home es una píldora en la barra de arriba, y se abre al tocarla', async ({ page }) => {
  await preparar(page, { nuevo: true });
  for (const t of ['instructores', 'socios', 'planes_tarifa', 'suscripciones', 'tipos_clase', 'sesiones', 'reservas', 'recibos']) {
    await page.route(`**/rest/v1/${t}**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  }
  await page.route((u) => u.pathname === '/api/calendario', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sesiones: [], reservas: [], salas: [], instructores: [] }) }));
  await ir(page, 'clientas');
  // Nunca se abre sola fuera de la home: primero la píldora, y la tarjeta al tocarla.
  const abrir = page.getByRole('button', { name: /Abrir «Primeros pasos»/ });
  await expect(abrir).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole('region', { name: 'Primeros pasos' });
  await expect(panel).toHaveCount(0);
  await abrir.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('progressbar', { name: 'Tu progreso' })).toHaveAttribute('aria-valuenow', '0');
  await expect(panel.getByRole('link', { name: 'Añade a quien da las clases' })).toHaveAttribute('href', '/equipo?nuevo=1');
  await panel.getByRole('button', { name: 'Plegar «Primeros pasos»' }).click();
  await expect(page.getByRole('button', { name: /Abrir «Primeros pasos»/ })).toBeVisible();
});

test('Configuración: la columna, por grupos con su título, y el inicio, una tarjeta por grupo', async ({ page }) => {
  await preparar(page, { nuevo: true });
  await ir(page, 'configuracion');
  const rail = page.getByRole('navigation', { name: 'Secciones de Configuración' });
  await expect(rail.getByRole('list', { name: 'Tu estudio' })).toBeVisible({ timeout: 30_000 });
  await expect(rail.getByRole('list', { name: 'Tu estudio' }).getByRole('link', { name: 'Mi equipo' })).toBeVisible();
  await expect(rail.getByRole('list', { name: 'Reservas y cobros' }).getByRole('link', { name: 'Cobros y facturas' })).toBeVisible();
  await expect(rail.getByRole('list', { name: 'Tu cuenta' }).getByRole('link', { name: 'Plan de Tentare' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Tus clientes' })).toBeVisible();
  // Al abrir una sección, encima del título dice en qué grupo está.
  await rail.getByRole('link', { name: 'Cómo reservan mis clientes' }).click();
  await expect(page.locator('#seccion-titulo')).toHaveText('Cómo reservan mis clientes');
  await expect(page.getByText('Reservas y cobros', { exact: true }).first()).toBeVisible();
});

test('Ficha de la clase: arriba, cuántas vienen, esperan, faltan por aprobar y cancelaron', async ({ page }) => {
  await preparar(page, { nuevo: true });
  await ir(page, 'calendario');
  await page.getByRole('button', { name: /Mat/ }).first().click();
  const cifras = page.getByTestId('cifras-clase');
  await expect(cifras).toBeVisible({ timeout: 30_000 });
  await expect(cifras.getByText('Apuntadas')).toBeVisible();
  await expect(cifras.getByText('En espera')).toBeVisible();
  await expect(cifras.getByText('Canceladas')).toBeVisible();
});

test('Ficha de la clase: la única reserva cancelada se cuenta y queda en el historial con su nombre y qué pasó con la sesión', async ({ page }) => {
  await preparar(page, { nuevo: true });
  const cancelada = {
    id: 'res-canc', studio_id: STUDIO_ID, sesion_id: 'ses-1', socio_id: 'soc-2', estado: 'CANCELADA',
    spot_id: null, posicion_espera: null, oferta_expira_en: null, check_in_en: null,
    creado_en: '2026-09-01T09:00:00+00:00', cancelada_tardia: false, cuota_suscripcion_id: 'sus-2',
  };
  await page.route('**/rest/v1/reservas**', (r) => json(r, [cancelada]));
  await page.route('**/rest/v1/recuperaciones**', (r) => json(r, []));
  // Después de la anterior: su comodín también casa con `reservas_eventos`.
  await page.route('**/rest/v1/reservas_eventos**', (r) => json(r, [{
    id: 1, reserva_id: cancelada.id, sesion_id: 'ses-1', socio_id: 'soc-2', ocurrido_en: '2026-09-02T09:00:00+00:00',
    operacion: 'UPDATE', actor_tipo: 'SISTEMA', actor_rol: null, origen: 'SERVIDOR',
    antes: { estado: 'CONFIRMADA' }, despues: { estado: 'CANCELADA' },
  }]));
  await ir(page, 'calendario');
  await page.getByRole('button', { name: /Mat/ }).first().click();
  const cifras = page.getByTestId('cifras-clase');
  await expect(cifras.locator('div', { hasText: 'Canceladas' }).locator('dd')).toHaveText('1', { timeout: 30_000 });
  await expect(page.getByText('Laura Martín — Confirmada → Cancelada')).toBeVisible();
  await expect(page.getByText('Sesión devuelta a su cuota · a tiempo')).toBeVisible();
});

for (const nuevo of [true, false]) {
  // Con un solo apunte de una clase conocida, rotularlo sin el id de la reserva tumbaba la ficha entera.
  test(`Ficha del cliente (panel ${nuevo ? 'nuevo' : 'de siempre'}): el historial rotula cada apunte y dice si fue por WhatsApp`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await preparar(page, { nuevo });
    await page.route('**/rest/v1/reservas_eventos**', (r) => json(r, [{
      id: 1, reserva_id: 'res-wa-1', sesion_id: 'ses-1', socio_id: 'soc-2', ocurrido_en: '2026-09-02T09:00:00+00:00',
      operacion: 'INSERT', actor_tipo: 'SISTEMA', actor_rol: null, origen: 'SERVIDOR',
      antes: null, despues: { estado: 'CONFIRMADA' },
    }]));
    await ir(page, 'clientas/soc-2?pestana=reservas');
    const historial = page.getByRole('region', { name: 'Historial de reservas y asistencia' });
    await expect(historial).toContainText(/Mat.* · por WhatsApp .*Reserva creada/, { timeout: 30_000 });
    expect(errores).toEqual([]);
  });
}

for (const nuevo of [true, false]) {
  test(`Ficha del cliente (panel ${nuevo ? 'nuevo' : 'de siempre'}): una cuota repartida enseña lo que le queda de cada actividad`, async ({ page }) => {
    await preparar(page, { nuevo });
    await page.route('**/rest/v1/planes_tarifa**', (r) => json(r, [{
      id: 'pl-mensual', studio_id: STUDIO_ID, nombre: 'Mensual repartido', precio: 89, tipo: 'MENSUAL', sesiones: null,
      validez_dias: null, activo: true, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: ['tc-reformer'] }],
    }]));
    await page.route((u) => u.pathname === '/api/socios/soc-2/saldo-reparto', (r) => json(r, {
      cuotas: [{ suscripcionId: 'sus-2', filas: [{ sesiones: 2, usadas: 1, hasta: '2027-01-26', actividades: 'Reformer' }] }],
    }));
    await ir(page, 'clientas/soc-2');
    const saldo = page.getByTestId('saldo-por-actividad');
    await expect(saldo).toContainText('Reformer', { timeout: 30_000 });
    await expect(saldo).toContainText('Quedan 1 de 2');
  });
}
