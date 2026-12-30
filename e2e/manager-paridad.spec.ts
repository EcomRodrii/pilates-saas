import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, clase, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID } from './panel-sembrado';

// Lo que la pantalla corta de Manager no tiene sigue al alcance desde el teléfono, pedido a propósito, y con vuelta.
test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

// Las pantallas cortas de Manager quedan para cuando el marco nuevo está apagado; con él, el teléfono pinta el panel.
// Se registra después de `montar`: gana la última ruta.
const sinMarcoNuevo = (page: Page) => page.route((u) => u.pathname === '/api/estudio/interruptores',
  (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ panelNuevo: true, shellNuevo: false }) }));

const PANTALLAS = [
  ['/calendario', 'Calendario completo'], ['/cobros', 'Todas las opciones de cobros'],
  ['/equipo', 'Todas las opciones del equipo'], ['/informes', 'Informes completos'], ['/productos', 'Todas las opciones de cuotas y bonos'],
] as const;

test('cada pantalla corta abre la completa del panel en el mismo teléfono', async ({ page }) => {
  // Las dos siembras: la de Manager para la pantalla corta y la del panel para la completa (si no, no confirma el rol).
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await sinMarcoNuevo(page);
  for (const [ruta, texto] of PANTALLAS) {
    await page.goto(ruta);
    const fila = page.getByRole('link', { name: texto });
    await expect(fila, ruta).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/paridad-${ruta.slice(1)}-corta.png`, fullPage: true });
    await fila.tap();
    await expect(page.locator('[data-panel-contenido]'), ruta).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.gm-esqueleto:visible'), ruta).toHaveCount(0);
    await cabeDeLado(page, `${ruta} completa`);
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/paridad-${ruta.slice(1)}-completa.png`, fullPage: true });
  }
});

test('Clientes: desde su título se llega a los filtros del panel', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await sinMarcoNuevo(page);
  await page.goto('/clientas');
  await page.getByRole('button', { name: 'Clientes', exact: true }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: 'Cambiar de sección' }).getByRole('link', { name: 'Filtros y etiquetas' }).tap();
  await expect(page.locator('[data-panel-contenido]')).toBeVisible({ timeout: 60_000 });
});

test('con el marco nuevo, el teléfono abre directamente la pantalla del panel', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  for (const [ruta] of PANTALLAS) {
    await page.goto(ruta);
    await expect(page.locator('.panel-app[data-panel-movil] [data-panel-contenido]'), ruta).toBeVisible({ timeout: 60_000 });
  }
});

test('Ajustes: lo de cada día a la vista, agrupado por tarea', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await sinMarcoNuevo(page);
  await page.goto('/configuracion');
  for (const nombre of ['Tipos de clase', 'Cómo reservan', 'Cuándo se cobra la cuota']) {
    await expect(page.getByRole('link', { name: nombre, exact: true }), nombre).toBeVisible({ timeout: 60_000 });
  }
  // Una sola entrada por tarea, sea botón o enlace.
  for (const nombre of ['Horario', 'Salas', 'Cerrar el centro']) {
    await expect(page.getByRole('button', { name: nombre, exact: true }).or(page.getByRole('link', { name: nombre, exact: true })), nombre).toHaveCount(1);
  }
  await cabeDeLado(page, 'ajustes');
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/paridad-ajustes.png', fullPage: true });
});

test('el instructor no recibe accesos al panel', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR' });
  await page.goto('/calendario');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Calendario completo' })).toHaveCount(0);
});

test('la clase de una serie ofrece editar la serie y lleva a su formulario', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180, { serie: true })], alumnas: [] });
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Editar clase' }).tap({ timeout: 60_000 });
  const menu = page.getByRole('dialog', { name: 'Editar clase' });
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/paridad-clase-menu.png' });
  await menu.getByRole('button', { name: /Editar la serie/ }).tap();
  await expect(page).toHaveURL(/\/calendario\?sesion=c-futura&completo=1&editar=1/);
});

for (const [fila, mas, destino, contenido] of [
  ['Horario', 'Todas las opciones del horario', /\/configuracion\?tab=estudio#horario/, (p: Page) => p.getByLabel(/^Abre el lunes$/i)],
  ['Salas', 'Todas las opciones de salas', /\/configuracion\?tab=estudio&abrir=salas/, (p: Page) => p.getByRole('button', { name: 'Editar sala' })],
  ['Cerrar el centro', 'Todas las opciones de cierres', /\/configuracion\?tab=estudio#cerrar-el-centro/, (p: Page) => p.getByText('Hasta (incluido)')],
] as const) {
  test(`Ajustes → ${fila}: desde su hoja se llega a la configuración completa`, async ({ page }) => {
    await montarPanel(page);
    await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
    await sinMarcoNuevo(page);
    await page.goto('/configuracion');
    await page.getByRole('button', { name: fila, exact: true }).tap({ timeout: 60_000 });
    await page.getByRole('link', { name: mas }).tap({ timeout: 60_000 });
    await expect(page).toHaveURL(destino);
    // No vale con que cargue el panel: tiene que verse lo de esa tarea.
    await expect(contenido(page).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  });
}

test('Ajustes → Horario con cambios sin guardar: salir a la completa pregunta antes', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await sinMarcoNuevo(page);
  await page.goto('/configuracion');
  await page.getByRole('button', { name: 'Horario', exact: true }).tap({ timeout: 60_000 });
  const domingo = page.getByRole('switch', { name: 'Abierto el domingo' });
  const antes = await domingo.getAttribute('aria-checked', { timeout: 60_000 });
  await domingo.tap();
  const mas = page.getByRole('link', { name: 'Todas las opciones del horario' });
  await mas.tap();
  const pregunta = page.getByRole('dialog', { name: '¿Salir sin guardar?' });
  await pregunta.getByRole('button', { name: 'Seguir editando' }).tap();
  // Sigue en la hoja, con lo cambiado.
  await expect(domingo).not.toHaveAttribute('aria-checked', antes!);
  await expect(page).not.toHaveURL(/tab=estudio/);
  await mas.tap();
  await pregunta.getByRole('button', { name: 'Salir sin guardar' }).tap();
  await expect(page).toHaveURL(/\/configuracion\?tab=estudio#horario/);
});

test('la ficha conserva sus dos caminos: el bono en su pantalla y la ficha completa', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await sinMarcoNuevo(page);
  // Después de montar: registrado antes, ganaría el comodín del arnés.
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ficha: {
    id: 'soc-2', nombre: 'Laura Martín', email: null, telefono: null, proximas: [], ultimas: [],
    planes: [{ id: 'sus-2', nombre: 'Mensual ilimitado', saldo: '—', estado: 'ACTIVA', hasta: null }],
  } }) }));
  await page.goto('/manager/clientes/soc-2');
  const bono = page.getByRole('link', { name: 'Gestionar bono o cuota' });
  const completa = page.getByRole('link', { name: 'Ficha completa' });
  await expect(completa).toBeVisible({ timeout: 60_000 });
  await bono.tap();
  await expect(page.getByTestId('gestion-bonos')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Atrás' }).tap();
  await expect(completa).toBeVisible({ timeout: 60_000 });
  await completa.tap();
  await expect(page).toHaveURL(/\/clientas\/soc-2\?completo=1/);
  await expect(page.locator('[data-panel-contenido]')).toBeVisible({ timeout: 60_000 });
  await page.goBack();
  await expect(bono).toBeVisible({ timeout: 60_000 });
});

for (const alcance of ['serie', 'toda']) {
  test(`cancelar la serie desde el móvil (${alcance}): abre su confirmación y no cancela nada solo`, async ({ page }) => {
    await montarPanel(page);
    await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
    const fila = (id: string, dias: number) => {
      const inicio = new Date(Date.now() + dias * 86_400_000);
      return { id, studio_id: STUDIO_ID, tipo_clase_id: 'tc-reformer', sala_id: null, instructor_id: null, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString(), aforo_maximo: 8, cancelada: false, notas: null, serie_id: 'serie-1' };
    };
    const escrituras: string[] = [];
    // Después de montar: registrado antes, ganaría el comodín del arnés.
    await page.route('**/rest/v1/sesiones**', (r) => {
      if (r.request().method() !== 'GET') escrituras.push(r.request().method());
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify([fila('s-1', 2), fila('s-2', 9)]) });
    });
    await page.goto(`/calendario?sesion=s-2&completo=1&cancelar=${alcance}`);
    const pregunta = page.getByRole('dialog', { name: alcance === 'toda' ? '¿Cancelar 2 clases de esta serie?' : '¿Cancelar la próxima clase de esta serie?' });
    await expect(pregunta).toBeVisible({ timeout: 60_000 });
    await cabeDeLado(page, `cancelar ${alcance}`);
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/paridad-cancelar-${alcance}.png` });
    expect(escrituras).toEqual([]);
  });
}

test('si la clase del enlace no carga, abrir otra serie no pregunta por cancelarla', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  const hoyMadrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  const mediodia = new Date(`${hoyMadrid}T12:00:00+01:00`).getTime();
  const fila = (id: string, dias: number) => {
    const inicio = new Date(mediodia + dias * 86_400_000);
    return { id, studio_id: STUDIO_ID, tipo_clase_id: 'tc-reformer', sala_id: null, instructor_id: null, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString(), aforo_maximo: 8, cancelada: false, notas: null, serie_id: 'serie-1' };
  };
  const escrituras: string[] = [];
  await page.route('**/rest/v1/sesiones**', (r) => {
    if (r.request().method() !== 'GET') escrituras.push(r.request().method());
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify([fila('s-hoy', 0), fila('s-9', 9)]) });
  });
  // La agenda del teléfono lee de `/api/calendario`, no de la tabla: las mismas dos clases por los dos caminos.
  await page.route((u) => u.pathname === '/api/calendario', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    sesiones: [fila('s-hoy', 0), fila('s-9', 9)].map((f) => ({ id: f.id, studioId: STUDIO_ID, tipoClaseId: f.tipo_clase_id, salaId: null, instructorId: null, inicio: f.inicio, fin: f.fin, aforoMaximo: 8, cancelada: false, notas: null, serieId: f.serie_id })),
    reservas: [], sustituciones: [], salas: [], instructores: [], horaApertura: '07:00', horaCierre: '21:00', horarioSemana: [], rol: 'PROPIETARIO',
  }) }));
  await page.goto('/calendario?sesion=no-existe&completo=1&cancelar=toda');
  await page.locator('[data-agenda-clase="s-hoy"] button').first().tap({ timeout: 60_000 });
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await expect(page.getByRole('dialog', { name: /de esta serie\?/ })).toHaveCount(0);
  expect(escrituras).toEqual([]);
});
