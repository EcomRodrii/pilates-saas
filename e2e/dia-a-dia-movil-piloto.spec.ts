import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// El día a día en el teléfono (piloto): Calendario y ficha de clase, Equipo, Citas, Sustituciones y Mensajería.
// Las mismas funciones que en el ordenador; mirar, filtrar y abrir no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

const enDias = (n: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const cita = (id: string, socio: string, tipo: string, precio: number, estado = 'CONFIRMADA') => ({
  id, studio_id: STUDIO_ID, socio_id: socio, instructor_id: 'ins-marta', tipo, inicio: enDias(2, 10), fin: enDias(2, 11), estado, precio, notas: null, pagada: false,
});
const baja = (id: string, estado: string, dias: number) => ({
  id, studio_id: STUDIO_ID, estado, instructor_original_id: 'ins-marta', sesion_id: 'ses-6', sustituta_final_id: estado === 'confirmada' ? 'ins-cloe' : null,
  sesiones: { id: 'ses-6', inicio: enDias(dias, 9), tipo_clase_id: 'tc-mat' },
  ranking: [{ instructor_id: 'ins-cloe', nombre: 'Cloe', compatibilidad: 65, veces: 0, motivos: ['está disponible'] }],
  sustitucion_contactos: [{ instructor_id: 'ins-cloe', estado: estado === 'confirmada' ? 'aceptado' : 'enviado' }],
  creado_en: enDias(-1, 9), resuelto_en: estado === 'confirmada' ? enDias(-1, 10) : null,
});

async function abrir(page: Page, ruta: string, studioId = 'studio-1') {
  await montar(page);
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true })));
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO)));
  await page.route('**/rest/v1/citas**', (r) => r.fulfill(json([cita('cita-1', 'soc-1', 'PRIVADA', 45), cita('cita-2', 'soc-2', 'FISIOTERAPIA', 60), cita('cita-3', 'soc-3', 'EVALUACION', 30, 'PENDIENTE')])));
  await page.route((u) => u.pathname === '/api/sustituciones', (r) => r.fulfill(json({
    sustituciones: [baja('sus-a', 'contactando', 3), baja('sus-b', 'confirmada', 4)], avisarAlumnas: true, modoAutonomia: 'asistido', autonomiaDisponible: true, equipo: { total: 2, sinDisponibilidad: [] },
  })));
  const escrituras: string[] = [];
  page.on('request', (r) => {
    const donde = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && (/^\/rest\/v1\/(?!rpc\/)/.test(donde) || /^\/api\/(sesiones|series|reservas|calendario|citas|sustituciones|equipo|recibos|cobros|mensajeria|estudio)(\/|$)/.test(donde))) escrituras.push(`${r.method()} ${donde}`);
  });
  await ir(page, ruta);
  return escrituras;
}

async function fotos(page: Page, nombre: string) {
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await retratar(page, `${CAPTURAS}/${nombre}-${ancho}.png`);
  }
}

test('calendario: fecha con flechas y hoy, vistas, filtros y ficha de clase, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'calendario?completo=1');
  const vistas = page.getByRole('group', { name: 'Vista' });
  await expect(vistas).toBeVisible({ timeout: 60_000 });
  // Lo mismo que en el ordenador: buscar, más herramientas y crear.
  for (const n of ['Buscar clase', 'Más herramientas', 'Crear clase']) await expect(page.getByRole('button', { name: n })).toBeVisible();

  await vistas.getByRole('button', { name: 'Semana', exact: true }).tap();
  await expect(page.locator('[data-agenda-clase]').first()).toBeVisible();
  await fotos(page, 'f3-despues-calendario-semana');
  // Las flechas y «Hoy»: antes, en el teléfono, solo se podía cambiar con el desplegable.
  const primero = () => page.locator('[data-agenda-dia]').first().getAttribute('data-agenda-dia');
  const estaSemana = await primero();
  await page.getByRole('button', { name: 'Semana siguiente' }).tap();
  await expect.poll(primero).not.toBe(estaSemana);
  await page.getByRole('button', { name: 'Hoy', exact: true }).tap();
  await expect.poll(primero).toBe(estaSemana);

  await page.getByRole('button', { name: 'Filtrar por sala o instructor' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Filtrar' });
  await hoja.getByLabel('Sala').selectOption({ label: 'Sala Mat' });
  await retratar(page, `${CAPTURAS}/f3-despues-calendario-filtros-320.png`);
  await hoja.getByRole('button', { name: 'Quitar filtros' }).tap();
  await hoja.getByRole('button', { name: 'Ver el calendario' }).tap();
  await expect(hoja).toBeHidden();

  await page.locator('[data-agenda-clase] > button').first().tap();
  const ficha = page.getByTestId('ficha-clase');
  await expect(ficha).toBeVisible();
  for (const n of ['Cerrar la ficha', 'Clase anterior', 'Clase siguiente', 'Más acciones de la clase']) {
    const b = ficha.getByRole('button', { name: n });
    await expect(b).toBeVisible();
    expect((await b.boundingBox())!.height, n).toBeGreaterThanOrEqual(44);
  }
  await fotos(page, 'f3-despues-clase');
  await ficha.getByRole('button', { name: 'Cerrar la ficha' }).tap();

  await vistas.getByRole('button', { name: 'Día', exact: true }).tap();
  await expect(page.getByRole('group', { name: 'Días de la semana' })).toBeVisible();
  await fotos(page, 'f3-despues-calendario-dia');
  expect(escrituras).toEqual([]);
});

test('equipo: filas, filtros y la hoja de cada persona con todas sus acciones, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'equipo?completo=1');
  await expect(page.getByTestId('fila-equipo').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('cifras-equipo')).toBeVisible();
  await expect(page.getByText('Quién da las clases esta semana')).toBeVisible();
  await fotos(page, 'f3-despues-equipo');

  await page.getByRole('button', { name: 'Filtrar y ordenar' }).tap();
  const filtros = page.getByRole('dialog', { name: 'Filtrar y ordenar' });
  await filtros.getByLabel('Rol').selectOption('INSTRUCTOR');
  await filtros.getByRole('button', { name: 'Ver a 1 persona' }).tap();
  await expect(page.getByTestId('fila-equipo')).toHaveCount(1);

  await page.getByRole('button', { name: 'Abrir a Marta Ruiz' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Marta Ruiz' });
  // Todo lo que en el ordenador está en la tarjeta y en su menú.
  for (const n of ['Editar ficha', 'Horas del mes', 'Vacaciones y bajas', 'Pasar sus clases a otra', 'Dar de baja']) await expect(hoja.getByRole('button', { name: n })).toBeAttached();
  await fotos(page, 'f3-despues-equipo-persona');
  await hoja.getByRole('button', { name: 'Editar ficha' }).tap();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Editar miembro' })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f3-despues-equipo-editar-320.png`);
  expect(escrituras).toEqual([]);
});

test('equipo: el enlace directo a una persona abre su hoja', async ({ page }) => {
  await abrir(page, 'equipo?completo=1&persona=ins-marta');
  await expect(page.getByRole('dialog', { name: 'Marta Ruiz' })).toBeVisible({ timeout: 60_000 });
});

test('citas: completar, cobrar y cancelar con el dedo, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'citas');
  await expect(page.getByTestId('fila-cita')).toHaveCount(3, { timeout: 60_000 });
  await fotos(page, 'f3-despues-citas');
  const abrirMenu = (n: number) => page.getByTestId('fila-cita').nth(n).getByRole('button', { name: /^Acciones de la cita/ }).tap();
  const menu = page.getByRole('menu');
  const privada = await page.getByTestId('fila-cita').evaluateAll((f) => f.findIndex((x) => x.textContent!.includes('Privada')));
  await abrirMenu(privada);
  for (const n of [/Completar/, /Registrar cobro/, /Cancelar la cita/]) await expect(menu.getByRole('menuitem', { name: n })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f3-despues-citas-menu-320.png`);
  await page.keyboard.press('Escape');
  // Fisioterapia nunca genera factura: solo su marca simple, como en el ordenador.
  await abrirMenu(await page.getByTestId('fila-cita').evaluateAll((f) => f.findIndex((x) => x.textContent!.includes('Fisioterapia'))));
  await expect(menu.getByRole('menuitem', { name: /Marcar como pagada/ })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Registrar cobro/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Filtrar por instructor' }).tap();
  await page.getByRole('dialog', { name: 'Instructor' }).getByRole('radio', { name: 'Marta Ruiz' }).tap();
  await expect(page.getByTestId('fila-cita')).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Nueva cita' }).tap();
  await expect(page.getByRole('dialog', { name: 'Nueva cita' })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f3-despues-citas-nueva-390.png`);
  expect(escrituras).toEqual([]);
});

test('sustituciones: la baja a la vista y el modo en su hoja, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'sustituciones');
  const modo = page.getByRole('button', { name: /Cómo cubre Tentare las bajas/ });
  await expect(modo).toContainText('Asistido', { timeout: 60_000 });
  await expect(page.getByText('Bajas abiertas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marcar una baja' }).first()).toBeVisible();
  await fotos(page, 'f3-despues-sustituciones');
  await modo.tap();
  const hoja = page.getByRole('dialog', { name: 'Cómo cubre las bajas' });
  for (const n of [/Manual/, /Asistido/, /Autónomo/, /Vacaciones/]) await expect(hoja.getByRole('radio', { name: n })).toBeVisible();
  await retratar(page, `${CAPTURAS}/f3-despues-sustituciones-modo-320.png`);
  expect(escrituras).toEqual([]);
});

test('mensajería: la bandeja y el hilo a pantalla completa, a 390 y 320', async ({ page }) => {
  await abrir(page, 'mensajeria?tab=conversaciones');
  const fila = page.getByRole('button', { name: /¿Puedo cambiar mi clase del jueves\?/ });
  await expect(fila).toBeVisible({ timeout: 60_000 });
  await fotos(page, 'f3-despues-mensajeria');
  await fila.tap();
  const hilo = page.getByRole('dialog', { name: /^Conversación con / });
  await expect(hilo).toBeVisible();
  await expect.poll(async () => Math.round((await hilo.boundingBox())!.height)).toBe(844);
  await expect(hilo.getByRole('textbox', { name: 'Mensaje' })).toBeInViewport();
  await retratar(page, `${CAPTURAS}/f3-despues-hilo-320.png`);
  await hilo.getByRole('button', { name: 'Volver a la lista de conversaciones' }).tap();
  await expect(hilo).toBeHidden();
});

test('otro estudio: las mismas pantallas, como estaban (el «antes»)', async ({ page }) => {
  test.setTimeout(240_000);
  await abrir(page, 'calendario?completo=1', STUDIO_ID);
  for (const [nombre, ruta] of [['calendario', 'calendario?completo=1'], ['equipo', 'equipo?completo=1'], ['citas', 'citas'], ['sustituciones', 'sustituciones'], ['mensajeria', 'mensajeria?tab=conversaciones']]) {
    await ir(page, ruta);
    await expect(page.locator('main h1').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-panel-movil], .pm-redondo')).toHaveCount(0);
    await fotos(page, `f3-antes-${nombre}`);
  }
});
