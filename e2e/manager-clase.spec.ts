import { test, expect, type Route } from '@playwright/test';
import { clase, fmtDia, foto, json, montar, UA_MAC } from './manager-sembrado';

// ───────────────────────────────────────────────────────�
// Tentare Manager (Fase 3a-1): crear una clase puntual y mover la hora o la sala, a tamaño de iPhone.
//
//   1. Propietaria: «+» en la agenda → hoja con los campos justos → «Crear clase» manda lo elegido y dice lo que
//      contesta el servidor.
//   2. Un rechazo del servidor (choque de sala) se enseña tal cual y la hoja sigue abierta con lo escrito.
//   3. Mover una clase futura: sin cambios no manda hora; cambiando la hora manda día y hora; dice los avisos por canal (correo y app), sin sumarlos como personas.
//   4. Si el aviso falló, lo dice (el cambio está guardado).
//   5. Instructora: ni «+» ni «Mover»; una clase ya empezada tampoco se mueve. Si el estudio le deja crear, «+» crea la suya por
//      su ruta, sin elegir instructora.
//   6. Teclado: se abre con Enter, se rellena y se envía con Enter, Escape cierra sin mandar nada.
//   8. Cancelar (F3a-2): icono en la cabecera → hoja que dice qué pasa → solo «Cancelar la clase» manda la petición (una vez) y se dice lo que contesta el servidor; si queda algo por arreglar (bono, correo) va primero y en rojo;
//      un rechazo se enseña tal cual; la instructora y una clase empezada no lo ofrecen.
//   7. Error y reintento: el rechazo deja la hoja abierta con lo escrito y el reintento avisa UNA vez; un doble toque manda UNA petición;
//      repetir un cambio ya hecho dice «No había nada que cambiar» y no vuelve a avisar.
//
// Capturas a 390 px con datos inventados: `MANAGER_CAPTURAS=<carpeta fuera del repo> npx playwright test e2e/manager-clase.spec.ts --project=chromium`.
//
// El servidor es un mock con estado (e2e/manager-sembrado.ts). El reparto de permisos y de sedes es del servidor y
// lo prueba `supabase/tests/gestion-clase-puntual.test.ts` contra la base real.
// ───────────────────────────────────────────────────────�

test.use({ userAgent: UA_MAC, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const OPCIONES = {
  tipos: [{ id: 't1', nombre: 'Reformer', duracionMin: 55 }, { id: 't2', nombre: 'Mat', duracionMin: 50 }],
  salas: [{ id: 's1', nombre: 'Sala 1' }, { id: 's2', nombre: 'Sala 2' }],
  instructoras: [{ id: 'i1', nombre: 'Ana Ferrer' }],
};

type Cuerpo = Record<string, unknown>;

async function sembrarClase(page: import('@playwright/test').Page, contestar: (b: Cuerpo, n: number) => { status?: number; body: unknown }, retardoMs = 0) {
  const peticiones: Cuerpo[] = [];
  await page.route((u) => u.pathname === '/api/gestion/clase', async (r: Route) => {
    const b = r.request().postDataJSON() as Cuerpo;
    if (b.accion === 'opciones') return json(r, OPCIONES);
    peticiones.push(b);
    const c = contestar(b, peticiones.length);
    if (retardoMs) await new Promise((ok) => setTimeout(ok, retardoMs));
    return json(r, c.body, c.status ?? 200);
  });
  return peticiones;
}

test('propietaria: «+» crea una clase puntual con lo elegido y dice lo que contesta el servidor', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-hoy', 30)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'ses-nueva', inicio: new Date().toISOString() } }));
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await expect(hoja).toBeVisible();
  const crear = hoja.getByRole('button', { name: 'Crear clase' });
  // Sin elegir nada el botón no se apaga sin explicarse: dice qué falta, y no manda nada.
  await crear.tap();
  await expect(hoja.getByRole('alert')).toHaveText('Faltan la clase, la sala y la hora.');
  await expect(hoja.getByLabel('Clase')).toHaveAttribute('aria-invalid', 'true');
  await expect(hoja.getByLabel('Instructora'), 'si solo hay una persona, ya está elegida').toHaveValue('i1');
  expect(peticiones).toHaveLength(0);
  await foto(page, 'f3a1-1-nueva-clase-vacia');

  await hoja.getByLabel('Clase').selectOption('t1');
  await hoja.getByLabel('Instructora').selectOption('i1');
  await hoja.getByLabel('Sala').selectOption('s2');
  await hoja.getByLabel('Hora').fill('10:30');
  await expect(hoja.getByRole('alert')).toHaveCount(0);
  await expect(hoja, 'la hora a la que acaba, a la vista').toContainText('10:30 – 11:25');
  await foto(page, 'f3a1-2-nueva-clase-rellena');
  await crear.tap();

  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toBeVisible();
  await expect(hoja).toBeHidden();
  expect(peticiones).toHaveLength(1);
  expect(peticiones[0]).toMatchObject({ accion: 'crear', tipoClaseId: 't1', salaId: 's2', instructorId: 'i1', hora: '10:30' });
  expect(peticiones[0].fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(registro.sinSembrar).toEqual([]);
});

test('un choque de sala se enseña tal cual y la hoja sigue abierta con lo escrito', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-hoy', 30)] });
  await sembrarClase(page, () => ({ status: 409, body: { error: 'La sala está ocupada a esa hora. Elige otra sala u otra hora.' } }));
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await hoja.getByLabel('Clase').selectOption('t1');
  await hoja.getByLabel('Instructora').selectOption('i1');
  await hoja.getByLabel('Sala').selectOption('s1');
  await hoja.getByLabel('Hora').fill('09:00');
  await hoja.getByRole('button', { name: 'Crear clase' }).tap();
  await expect(hoja.getByRole('alert')).toContainText('La sala está ocupada');
  await foto(page, 'f3a1-3-error-sala-ocupada');
  await expect(hoja).toBeVisible();
  await expect(hoja.getByLabel('Hora')).toHaveValue('09:00');
  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toHaveCount(0);
});

test('mover una clase futura: la hora se manda solo si cambia y se dicen los avisos por canal', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'c-futura', porCorreo: 3, enApp: 3, avisoFallido: false } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s2');
  await foto(page, 'f3a1-4-mover-clase');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Clase movida · avisos: 3 por correo, 3 en la app' })).toBeVisible();
  await foto(page, 'f3a1-5-clase-movida-avisadas');
  expect(peticiones[0]).toEqual({ accion: 'mover', sesionId: 'c-futura', salaId: 's2' });

  await page.getByRole('button', { name: 'Mover clase' }).tap();
  const manana = fmtDia.format(new Date(Date.now() + 2 * 86_400_000));
  await hoja.getByLabel('Día').fill(manana);
  await hoja.getByLabel('Hora').fill('18:15');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect.poll(() => peticiones.length).toBe(2);
  expect(peticiones[1]).toEqual({ accion: 'mover', sesionId: 'c-futura', fecha: manana, hora: '18:15' });
});

test('«Editar clase» reúne día, hora, duración, sala, tipo y aforo, y en una serie cambia solo esta', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180, { serie: true })], alumnas: [] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'c-futura', porCorreo: 0, enApp: 0, avisoFallido: false } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Editar clase' }).tap({ timeout: 60_000 });
  const menu = page.getByRole('dialog', { name: 'Editar clase' });
  await expect(menu).toContainText('Solo esta clase');
  await expect(menu.getByRole('button', { name: 'Aforo (8 plazas)' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Quién la da' })).toBeVisible();
  await foto(page, 'editar-1-menu');
  await menu.getByRole('button', { name: 'Día, hora, duración y sala' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Duración').selectOption('45');
  await foto(page, 'editar-2-duracion');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect.poll(() => peticiones.length).toBe(1);
  expect(peticiones[0]).toEqual({ accion: 'mover', sesionId: 'c-futura', duracionMin: 45, soloEsta: true });

  await page.getByRole('button', { name: 'Editar clase' }).tap();
  await menu.getByRole('button', { name: 'Tipo de clase' }).tap();
  const tipos = page.getByRole('dialog', { name: 'Tipo de clase' });
  await expect(tipos).toContainText('La hora, la duración y el aforo no cambian.');
  await foto(page, 'editar-3-tipo');
  await tipos.getByRole('list').getByRole('button').first().tap();
  await expect.poll(() => peticiones.length).toBe(2);
  expect(peticiones[1]).toEqual({ accion: 'tipo', sesionId: 'c-futura', tipoClaseId: 't2' });
});

test('una futura sin reservas y una con reservas tienen «Editar clase»; con reservas el tipo se explica y no se ofrece', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Editar clase' }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: 'Editar clase' }).getByRole('button', { name: 'Tipo de clase' }).tap();
  const tipos = page.getByRole('dialog', { name: 'Tipo de clase' });
  await expect(tipos).toContainText('Hay personas apuntadas o esperando');
  await expect(tipos.getByRole('list')).toHaveCount(0);
  await foto(page, 'editar-4-tipo-con-reservas');
  expect(peticiones).toHaveLength(0);
});

for (const [caso, alumnas] of [['vacía', []], ['con historial', [{ reservaId: 'r1', nombre: 'Laura M.', estado: 'asistio' as const }]]] as const) {
  test(`una clase pasada ${caso} dice que no se puede cambiar y no ofrece editarla`, async ({ page }) => {
    await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-antes', -840)], alumnas: [...alumnas] });
    await page.goto('/manager/clase/c-antes');
    await expect(page.getByTestId('clase-sin-cambios')).toHaveText('Esta clase ya ha terminado; no se puede cambiar.', { timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Editar clase' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mover clase' })).toHaveCount(0);
    await foto(page, `editar-5-pasada-${alumnas.length}`);
  });
}

test('una pasada de una serie lleva a las próximas', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-antes', -840, { serie: true })], alumnas: [], proximas: [{ id: 'c-siguiente', fecha: '2027-01-04', hora: '09:00' }] });
  await page.goto('/manager/clase/c-antes');
  const proximas = page.getByRole('region', { name: 'Próximas de esta serie' });
  await expect(proximas.getByRole('button')).toHaveCount(1, { timeout: 60_000 });
  await foto(page, 'editar-6-pasada-serie');
  await proximas.getByRole('button').tap();
  await expect(page).toHaveURL(/\/manager\/clase\/c-siguiente$/);
});

for (const ancho of [320, 375]) {
  test(`agenda a ${ancho}px: cada clase dice si está próxima, en curso, finalizada o cancelada`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 700 });
    await montar(page, { rol: 'PROPIETARIO', clases: [
      clase('c-fin', -120, { tipo: 'Mat' }), clase('c-ahora', -10, { tipo: 'Yoga' }),
      clase('c-luego', 30, { tipo: 'Reformer' }), clase('c-no', 45, { tipo: 'Barre', cancelada: true }),
    ] });
    await page.goto('/manager/agenda');
    for (const [tipo, estado] of [['Mat', 'Finalizada'], ['Yoga', 'En curso'], ['Reformer', 'Próxima'], ['Barre', 'Cancelada']]) {
      await expect(page.getByTestId('clase-manager').filter({ hasText: tipo }).getByTestId('estado-clase')).toHaveText(estado, { timeout: 60_000 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
    await foto(page, `estado-agenda-${ancho}`);
  });
}

test('el estado de la ficha cambia solo de próxima a en curso', async ({ page }) => {
  await page.clock.install();
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 10)] });
  await page.goto('/manager/clase/c-futura');
  await expect(page.getByTestId('estado-clase')).toHaveText('Próxima', { timeout: 60_000 });
  await page.clock.fastForward(11 * 60_000);
  await expect(page.getByTestId('estado-clase')).toHaveText('En curso');
});

test('si el aviso falló, lo dice: el cambio está guardado pero las clientas no lo saben', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'c-futura', porCorreo: 0, enApp: 0, avisoFallido: true } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s1');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'No se ha podido avisar a las clientas' })).toBeVisible();
});

// La agenda abre en el día de HOY (Madrid) y la clase está a +180 min: desde las 21:00 de Madrid cae en el día siguiente
// (y el domingo, en la semana siguiente), así que antes el test no la veía cada noche. Ahora va al día real de la clase.
// Además de con el reloj real, se prueba con el del navegador FIJO a ambos lados de la frontera: no depende de la hora del CI.
const CASOS_INSTRUCTORA: Array<{ cuando: string; ahora?: number }> = [
  { cuando: 'con el reloj real' },
  { cuando: 'martes 20:59 de Madrid: la clase cae hoy, a las 23:59', ahora: Date.parse('2026-12-22T19:59:00Z') },
  { cuando: 'martes 21:00 de Madrid: la clase cae mañana, a las 00:00', ahora: Date.parse('2026-12-22T20:00:00Z') },
  { cuando: 'domingo 21:00 de Madrid: la clase cae el lunes, en la semana siguiente', ahora: Date.parse('2026-12-27T20:00:00Z') },
];

for (const caso of CASOS_INSTRUCTORA) {
  test(`instructora: ni «+» ni «Mover»; una clase ya empezada tampoco se mueve${caso.ahora === undefined ? '' : ` (${caso.cuando})`}`, async ({ page }) => {
    if (caso.ahora !== undefined) await page.clock.setFixedTime(caso.ahora);
    const ahoraMs = caso.ahora ?? Date.now();
    const futura = clase('c-futura', 180, {}, ahoraMs);
    await montar(page, { rol: 'INSTRUCTOR', clases: [futura] });
    await page.goto('/manager/agenda');
    // El día seleccionado es el de la clase: hoy, mañana, o el lunes de la semana siguiente si hoy es domingo.
    const hoy = fmtDia.format(new Date(ahoraMs));
    if (futura.fecha !== hoy) {
      const domingo = new Date(`${hoy}T12:00:00Z`).getUTCDay() === 0;
      if (domingo) await page.getByRole('button', { name: 'Semana siguiente' }).tap({ timeout: 60_000 });
      else await page.getByRole('group', { name: 'Semana' }).getByRole('button').nth((new Date(`${futura.fecha}T12:00:00Z`).getUTCDay() + 6) % 7).tap({ timeout: 60_000 });
    }
    await expect(page.getByRole('group', { name: 'Semana' }).locator('[aria-pressed="true"]')).toHaveCount(1, { timeout: 60_000 });
    await expect(page.getByTestId('clase-manager')).toHaveCount(1, { timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Nueva clase' })).toHaveCount(0);
    await page.getByTestId('clase-manager').tap();
    await expect(page.getByTestId('resumen-lista').or(page.getByText('Nadie ha reservado'))).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Mover clase' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancelar clase' })).toHaveCount(0);
  });
}

test('equipo con la clase ya empezada: no se ofrece mover', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-ahora', -10)] });
  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Mover clase' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancelar clase' })).toHaveCount(0);
});

test('teclado: Enter abre la hoja, se rellena y se envía con Enter; Escape cierra sin mandar nada', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-hoy', 30)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'ses-nueva', inicio: new Date().toISOString() } }));
  await page.goto('/manager/agenda');
  const mas = page.getByRole('button', { name: 'Nueva clase' });
  await mas.waitFor({ timeout: 60_000 });
  await mas.focus();
  await page.keyboard.press('Enter');
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await expect(hoja).toBeVisible();

  // Escape cierra sin mandar nada y la agenda sigue ahí.
  await page.keyboard.press('Escape');
  await expect(hoja).toBeHidden();
  expect(peticiones).toHaveLength(0);

  // Segunda vez: Tab recorre los campos y Enter dentro de «Hora» envía el formulario.
  await mas.focus();
  await page.keyboard.press('Enter');
  await expect(hoja).toBeVisible();
  await hoja.getByLabel('Clase').selectOption('t2');
  await hoja.getByLabel('Instructora').selectOption('i1');
  await hoja.getByLabel('Sala').selectOption('s1');
  const hora = hoja.getByLabel('Hora');
  await hora.fill('11:15');
  await hora.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toBeVisible();
  expect(peticiones).toHaveLength(1);
  expect(peticiones[0]).toMatchObject({ accion: 'crear', tipoClaseId: 't2', salaId: 's1', instructorId: 'i1', hora: '11:15' });
});

test('error y reintento: el rechazo deja lo escrito y el reintento avisa UNA sola vez', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, (_b, n) => n === 1
    ? { status: 409, body: { error: 'Alguien ha cambiado esta clase a la vez. Ábrela de nuevo y vuelve a intentarlo.' } }
    : { body: { ok: true, sesionId: 'c-futura', porCorreo: 2, enApp: 0, avisoFallido: false } });
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s2');
  const guardar = hoja.getByRole('button', { name: 'Guardar' });
  await guardar.tap();
  await expect(hoja.getByRole('alert')).toContainText('Alguien ha cambiado esta clase');
  await expect(hoja).toBeVisible();
  await expect(hoja.getByLabel('Sala')).toHaveValue('s2');
  await expect(guardar, 'tras el error se puede reintentar').toBeEnabled();
  await expect(page.getByRole('status').filter({ hasText: 'Clase movida' })).toHaveCount(0);

  await guardar.tap();
  await expect(page.getByRole('status').filter({ hasText: 'Clase movida · avisos: 2 por correo' })).toHaveCount(1);
  await expect(hoja).toBeHidden();
  expect(peticiones).toHaveLength(2);
  expect(peticiones[1]).toEqual({ accion: 'mover', sesionId: 'c-futura', salaId: 's2' });
});

test('doble toque con la petición en vuelo manda UNA sola; repetir un cambio ya hecho no vuelve a avisar', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, (_b, n) => n === 1
    ? { body: { ok: true, sesionId: 'c-futura', porCorreo: 3, enApp: 3, avisoFallido: false } }
    : { body: { ok: true, sesionId: 'c-futura', porCorreo: 0, enApp: 0, avisoFallido: false, sinCambios: true } }, 900);
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s2');
  const guardar = hoja.locator('button[type=submit]');
  await guardar.tap();
  await expect(guardar, 'en vuelo: ocupado y sin poder repetirse').toBeDisabled();
  await expect(guardar).toHaveAttribute('aria-busy', 'true');
  await guardar.dispatchEvent('click');
  await hoja.getByLabel('Hora').press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Clase movida · avisos: 3 por correo, 3 en la app' })).toHaveCount(1);
  expect(peticiones, 'un doble toque no manda dos peticiones').toHaveLength(1);

  // El mismo cambio otra vez (p. ej. se perdió la respuesta): el servidor dice que no hay nada que cambiar.
  await page.getByRole('button', { name: 'Mover clase' }).tap();
  await hoja.getByLabel('Sala').selectOption('s2');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'No había nada que cambiar.' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'avisos:' })).toHaveCount(0);
  expect(peticiones).toHaveLength(2);
});

test('cancelar una clase: la hoja dice qué pasa, «Mantener» no manda nada y confirmar manda UNA petición y dice lo que contesta el servidor', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, () => ({
    body: { ok: true, sesionId: 'c-futura', reservasCanceladas: 3, porCorreo: 2, sinCorreo: 1, correoFallido: 0, bonosSinDevolver: 0 },
  }), 400);
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Cancelar clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: '¿Cancelar esta clase?' });
  await expect(hoja).toBeVisible();
  await expect(hoja).toContainText('Solo esta clase');
  await foto(page, 'f3a2-1-cancelar-confirmar');

  await hoja.getByRole('button', { name: 'Mantener la clase' }).tap();
  await expect(hoja).toBeHidden();
  expect(peticiones, 'mantener la clase no manda nada').toHaveLength(0);

  await page.getByRole('button', { name: 'Cancelar clase' }).tap();
  const confirmar = hoja.getByRole('button', { name: 'Cancelar la clase' });
  await confirmar.tap();
  await expect(page.getByRole('status').filter({ hasText: 'Clase cancelada · 3 reservas canceladas · avisos: 2 por correo, 1 sin correo' })).toBeVisible();
  await foto(page, 'f3a2-2-clase-cancelada');
  expect(peticiones).toEqual([{ accion: 'cancelar', sesionId: 'c-futura' }]);
});

test('cancelar: lo que queda por arreglar (bono sin devolver, correo que no salió) va primero y en rojo; la clase sí está cancelada', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  await sembrarClase(page, () => ({
    body: { ok: true, sesionId: 'c-futura', reservasCanceladas: 4, porCorreo: 1, sinCorreo: 0, correoFallido: 2, bonosSinDevolver: 1 },
  }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Cancelar clase' }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: '¿Cancelar esta clase?' }).getByRole('button', { name: 'Cancelar la clase' }).tap();
  const alerta = page.getByRole('alert').filter({ hasText: 'La clase sí está cancelada' });
  await expect(alerta).toBeVisible();
  await expect(alerta).toContainText('No hemos podido devolver la sesión al bono de una clienta');
  await expect(alerta).toContainText('A 2 clientas no les ha llegado el correo');
  await foto(page, 'f3a2-3-cancelada-con-pendientes');
});

test('cancelar: un rechazo del servidor se enseña tal cual y no se da la clase por cancelada', async ({ page }) => {
  await montar(page, { rol: 'MANAGER', clases: [clase('c-futura', 180)] });
  await sembrarClase(page, () => ({ status: 409, body: { error: 'Esa clase ya está cancelada.' } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Cancelar clase' }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: '¿Cancelar esta clase?' }).getByRole('button', { name: 'Cancelar la clase' }).tap();
  await expect(page.getByRole('alert').filter({ hasText: 'Esa clase ya está cancelada.' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Clase cancelada' })).toHaveCount(0);
});

test('instructora: si el estudio le deja, «+» crea su clase, por su ruta y sin elegir quién la da', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR', clases: [clase('c-hoy', 30)], creaClases: true });
  await sembrarClase(page, () => ({ status: 403, body: { error: 'No autorizado' } }));
  const delEquipo: string[] = [];
  page.on('request', (p) => { if (new URL(p.url()).pathname === '/api/gestion/clase') delEquipo.push(p.postData() ?? ''); });
  const suyas: Cuerpo[] = [];
  let puedeCrear = true;
  await page.route((u) => u.pathname === '/api/portal/instructora/clases', (r) => {
    const b = r.request().postDataJSON() as Cuerpo;
    if (b.accion === 'opciones') return json(r, puedeCrear ? { puedeCrear, tipos: OPCIONES.tipos, salas: OPCIONES.salas } : { puedeCrear, tipos: [], salas: [] });
    suyas.push(b);
    return json(r, { ok: true, sesionId: 'ses-suya', inicio: new Date().toISOString() });
  });
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await expect(hoja.getByLabel('Clase')).toBeEnabled();
  await expect(hoja.getByLabel('Instructora')).toHaveCount(0);
  await hoja.getByLabel('Clase').selectOption('t2');
  await hoja.getByLabel('Sala').selectOption('s1');
  await hoja.getByLabel('Hora').fill('10:30');
  await hoja.getByRole('button', { name: 'Crear clase' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toBeVisible();
  expect(suyas).toHaveLength(1);
  expect(suyas[0]).toMatchObject({ slug: 'pilates-centro', accion: 'crear', tipoClaseId: 't2', salaId: 's1', hora: '10:30' });
  expect(suyas[0], 'quién la da lo pone el servidor').not.toHaveProperty('instructorId');
  expect(delEquipo, 'ni las opciones se piden por la ruta del equipo').toEqual([]);
  expect(registro.sinSembrar).toEqual([]);

  // Se lo han quitado con la app abierta: lo dice, en vez de un formulario sin nada que elegir.
  puedeCrear = false;
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  await expect(hoja.getByRole('alert')).toHaveText('Tu estudio no deja que los instructores creen clases.');
  await expect(hoja.getByLabel('Clase')).toHaveCount(0);
});
