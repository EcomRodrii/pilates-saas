import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { montar, ir, STUDIO_ID, STUDIO_ROW, SUSCRIPCIONES } from './panel-sembrado';
import { conSesiones, fixtureSociaLista, sembrarSociaLista, SLUG, SOCIO_ID } from './socia-lista';

// Bonos combinados: un pago único que reparte sus sesiones por actividad. Red simulada con datos inventados: aquí se prueba
// lo que el panel guarda y lo que ve cada una; el cálculo del saldo se prueba contra Postgres (supabase/tests/bonos-combinados).

test.use({ timezoneId: 'Europe/Madrid' });

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

const ANCHOS = [320, 390, 768, 1280];

/** Nada se sale por la derecha: ni la página ni el panel abierto. */
async function cabe(page: Page, donde: Locator, ancho: number) {
  await page.setViewportSize({ width: ancho, height: 900 });
  await expect(donde).toBeVisible();
  // Con espera: al cambiar el ancho, el panel recoloca su columna con una transición.
  await expect.poll(() => donde.evaluate((el) => {
    const limite = document.documentElement.clientWidth;
    return [...el.querySelectorAll<HTMLElement>('*')].filter((x) => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && r.right > limite + 1 && getComputedStyle(x).visibility !== 'hidden' && !x.closest('[aria-hidden="true"]');
    }).slice(0, 3).map((x) => `${x.tagName}.${x.className}`);
  }), { message: `a ${ancho}px se sale por la derecha` }).toEqual([]);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/${test.info().title.slice(0, 22).replace(/\W+/g, '-')}-${ancho}.png`, fullPage: true, animations: 'disabled' });
}

// ── Panel ───────────────────────────────────────────────────────────────────

/** El panel que tienen todos los estudios: el sembrado, sin esto, enseña el marco antiguo. */
const panelActual = (page: Page) => page.route((u) => u.pathname === '/api/estudio/interruptores',
  (r) => json(r, { panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }));

const TIPOS = [
  { id: 't-ref', nombre: 'Reformer' }, { id: 't-yoga', nombre: 'Yoga' }, { id: 't-fue', nombre: 'Pilates Fuerza' }, { id: 't-bar', nombre: 'Barre' },
].map((t) => ({ ...t, studio_id: STUDIO_ID, duracion_min: 50, color: '#7FB2E5', activo: true }));

async function abrirEditor(page: Page, activo: boolean) {
  const guardadas: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: 1280, height: 900 });
  await montar(page);
  await panelActual(page);
  await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, bonos_combinados_activo: activo }));
  await page.route('**/rest/v1/tipos_clase**', (r) => json(r, TIPOS));
  await page.route('**/rest/v1/planes_tarifa**', (r) => {
    if (r.request().method() !== 'POST') return json(r, guardadas);
    const cuerpo = JSON.parse(r.request().postData() || '{}');
    guardadas.push(...(Array.isArray(cuerpo) ? cuerpo : [cuerpo]));
    return json(r, [], 201);
  });
  await page.route('**/rest/v1/plan_tipos_clase**', (r) => json(r, [], r.request().method() === 'POST' ? 201 : 200));
  await ir(page, 'productos');
  await page.getByRole('button', { name: 'Crear tarifa', exact: true }).first().click({ timeout: 30_000 });
  const dialogo = page.getByRole('dialog');
  await dialogo.getByRole('radio', { name: /^Bono/ }).click();
  return { dialogo, guardadas };
}

const fila = (d: Locator, n: number) => d.getByRole('group', { name: `Fila ${n}` });

test('panel: se crean las dos ofertas, con el total calculado, la caducidad de ejemplo y lo que se comparte', async ({ page }) => {
  test.setTimeout(150_000);
  const { dialogo: d, guardadas } = await abrirEditor(page, true);

  await d.getByPlaceholder(/^Ej\./).first().fill('Combinado compartido');
  await d.getByLabel('Precio').fill('69');
  await d.getByRole('radio', { name: /Repartir por actividad/ }).click();
  await fila(d, 1).getByRole('spinbutton').fill('2');
  await fila(d, 1).getByRole('button', { name: 'Reformer' }).click();
  await d.getByRole('button', { name: '+ Añadir otra fila' }).click();
  await fila(d, 2).getByRole('spinbutton').fill('2');
  await fila(d, 2).getByRole('button', { name: 'Yoga' }).click();
  await fila(d, 2).getByRole('button', { name: 'Pilates Fuerza' }).click();
  await expect(fila(d, 2).getByRole('button', { name: 'Reformer' }), 'una actividad no puede estar en dos filas').toBeDisabled();
  await expect(d.getByTestId('ayuda-combinado')).toContainText('Yoga y Pilates Fuerza comparten 2 sesiones en total.');
  await expect(d.getByTestId('total-combinado')).toContainText('4 en total');
  await expect(d).not.toContainText('al mes de');

  // Sin caducidad no se guarda; con ella, se ve el último día.
  await d.getByLabel('Caducidad').fill('');
  await d.getByRole('button', { name: /^(Crear|Guardar)/ }).last().click();
  await expect(d).toContainText('necesita caducidad');
  expect(guardadas).toHaveLength(0);
  await d.getByLabel('Caducidad').fill('30');
  await expect(d).toContainText(/Si lo compra hoy, vale hasta el \d{1,2} de [a-z]+ de \d{4}, incluido\./);
  await expect(d.getByTestId('resumen-reparto')).toContainText('No se renueva');

  // Con la venta cerrada no se puede dejar publicado, y se dice.
  const vender = d.getByRole('switch', { name: 'Disponible para vender' });
  await expect(vender).toBeDisabled();
  await expect(vender).not.toBeChecked();
  await expect(d).toContainText('Se guarda sin poner a la venta: cuando se abra, actívalo aquí.');

  for (const ancho of ANCHOS) await cabe(page, d, ancho);

  await page.setViewportSize({ width: 1280, height: 900 });
  await d.getByRole('button', { name: /^(Crear|Guardar)/ }).last().click();
  await expect.poll(() => guardadas.length).toBe(1);
  const [mix] = guardadas;
  expect(mix).toMatchObject({ tipo: 'BONO', precio: 69, sesiones: 4, validez_dias: 30, es_prueba: false, activo: false });
  expect((mix.reparto_sesiones as { sesiones: number; tipos: string[] }[]).map((g) => [g.sesiones, g.tipos]))
    .toEqual([[2, ['t-ref']], [2, ['t-yoga', 't-fue']]]);

  // La segunda oferta: cada actividad con las suyas.
  await expect(d).toBeHidden({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Crear tarifa', exact: true }).first().click();
  await d.getByRole('radio', { name: /^Bono/ }).click();
  await d.getByPlaceholder(/^Ej\./).first().fill('Combinado estricto');
  await d.getByLabel('Precio').fill('55');
  await d.getByLabel('Caducidad').fill('30');
  await d.getByRole('radio', { name: /Repartir por actividad/ }).click();
  await fila(d, 1).getByRole('spinbutton').fill('2');
  await fila(d, 1).getByRole('button', { name: 'Yoga' }).click();
  await d.getByRole('button', { name: '+ Añadir otra fila' }).click();
  await fila(d, 2).getByRole('spinbutton').fill('2');
  await fila(d, 2).getByRole('button', { name: 'Pilates Fuerza' }).click();
  await expect(d.getByTestId('ayuda-combinado')).not.toContainText('comparten 2 sesiones');
  await d.getByRole('button', { name: /^(Crear|Guardar)/ }).last().click();
  await expect.poll(() => guardadas.length).toBe(2);
  expect((guardadas[1].reparto_sesiones as { sesiones: number; tipos: string[] }[]).map((g) => [g.sesiones, g.tipos]))
    .toEqual([[2, ['t-yoga']], [2, ['t-fue']]]);
});

test('panel: con la función apagada, un bono no ofrece repartir por actividad', async ({ page }) => {
  const { dialogo } = await abrirEditor(page, false);
  await expect(dialogo.getByRole('radio', { name: /Solo algunas clases/ })).toBeVisible();
  await expect(dialogo.getByRole('radio', { name: /Repartir por actividad/ })).toHaveCount(0);
});

test('panel: con la venta cerrada, un bono publicado no se convierte en combinado, ni se guarda oculto', async ({ page }) => {
  // Las dos vías por las que se guarda una tarifa: la tabla y, si cambia qué cubre, la función de la base.
  const escrituras: string[] = [];
  await page.setViewportSize({ width: 1280, height: 900 });
  await montar(page);
  await panelActual(page);
  await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, bonos_combinados_activo: true }));
  await page.route('**/rest/v1/tipos_clase**', (r) => json(r, TIPOS));
  await page.route('**/rest/v1/rpc/guardar_tarifa**', (r) => {
    escrituras.push('guardar_tarifa');
    return json(r, null);
  });
  await page.route('**/rest/v1/planes_tarifa**', (r) => {
    if (r.request().method() !== 'GET') escrituras.push(r.request().method());
    return json(r, [{ id: 'p-1', studio_id: STUDIO_ID, nombre: 'Bono publicado', precio: 40, tipo: 'BONO', sesiones: 4, validez_dias: 30, activo: true }]);
  });
  await ir(page, 'productos');
  await page.getByRole('button', { name: 'Editar plan' }).or(page.getByRole('button', { name: /Bono publicado/ })).first().click({ timeout: 30_000 });
  const d = page.getByRole('dialog');
  await d.getByRole('radio', { name: /Repartir por actividad/ }).click();
  await fila(d, 1).getByRole('spinbutton').fill('2');
  await fila(d, 1).getByRole('button', { name: 'Reformer' }).click();
  await d.getByRole('button', { name: '+ Añadir otra fila' }).click();
  await fila(d, 2).getByRole('spinbutton').fill('2');
  await fila(d, 2).getByRole('button', { name: 'Yoga' }).click();

  // Se avisa antes de guardar, y el interruptor sigue como está guardado.
  await expect(d).toContainText('al convertirla dejaría de venderse');
  const vender = d.getByRole('switch', { name: 'Disponible para vender' });
  await expect(vender).toBeChecked();
  await expect(vender).toBeDisabled();

  await d.getByRole('button', { name: /^Guardar/ }).last().click();
  await expect(d).toContainText('No se ha guardado: Esta tarifa hoy se puede vender');
  await expect(d).toBeVisible();
  expect(escrituras).toEqual([]);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/conversion-bloqueada.png`, fullPage: true, animations: 'disabled' });
});

test('panel: la ficha de la clienta dice lo que queda de cada actividad y hasta cuándo', async ({ page }) => {
  test.setTimeout(90_000);
  await montar(page);
  await panelActual(page);
  const reparto = [{ id: 'g1', sesiones: 2, tipos: ['t-ref'] }, { id: 'g2', sesiones: 2, tipos: ['t-yoga', 't-fue'] }];
  await page.route('**/rest/v1/tipos_clase**', (r) => json(r, TIPOS));
  await page.route('**/rest/v1/planes_tarifa**', (r) => json(r, [{
    id: 'pl-cuota', studio_id: STUDIO_ID, nombre: 'Cuota repartida', precio: 90, tipo: 'MENSUAL', activo: true, reparto_sesiones: [{ id: 'g1', sesiones: 4, tipos: ['t-bar'] }],
  }, {
    id: 'pl-mix', studio_id: STUDIO_ID, nombre: 'Combinado 4', precio: 69, tipo: 'BONO', sesiones: 4, validez_dias: 30, activo: true, reparto_sesiones: reparto,
  }]));
  const combinado = {
    ...SUSCRIPCIONES[0], plan_id: 'pl-mix', sesiones_restantes: 2, bolsas: reparto.map((g, i) => ({ ...g, restantes: i ? 2 : 0 })),
  };
  let suscripciones = [combinado];
  await page.route('**/rest/v1/suscripciones**', (r) => json(r, suscripciones));
  await page.route((u) => u.pathname === '/api/socios/soc-1/saldo-reparto',
    (r) => json(r, { cuotas: [{ suscripcionId: 'sus-cuota', filas: [{ actividades: 'Barre', sesiones: 4, usadas: 1 }] }] }));
  await ir(page, 'socios/soc-1');
  const saldo = page.getByTestId('saldo-por-actividad').first();
  await expect(saldo).toBeVisible({ timeout: 30_000 });
  await expect(saldo).toContainText('pago único');
  await expect(saldo).toContainText(/Reformer\s*Quedan 0 de 2/);
  await expect(saldo).toContainText(/Yoga o Pilates Fuerza\s*Quedan 2 de 2/);
  for (const ancho of ANCHOS) await cabe(page, saldo, ancho);

  // Con una cuota repartida además, se ven los dos saldos.
  suscripciones = [{ ...SUSCRIPCIONES[1], id: 'sus-cuota', socio_id: 'soc-1', plan_id: 'pl-cuota' } as unknown as typeof combinado, combinado];
  await page.reload();
  await expect(page.getByTestId('saldo-por-actividad').filter({ hasText: 'Barre' })).toContainText('Quedan 3 de 4', { timeout: 30_000 });
  await expect(page.getByTestId('saldo-por-actividad').filter({ hasText: 'pago único' })).toContainText(/Reformer\s*Quedan 0 de 2/);
});

// ── App de la alumna ────────────────────────────────────────────────────────

const PLAN = {
  id: 'plan-mix', studioId: 'studio-test', nombre: 'Combinado 4', tipo: 'BONO', sesiones: 4, validezDias: 30, precio: 69, activo: true,
  tiposClaseIds: ['tc-r', 'tc-y', 'tc-f'], repartoSesiones: [{ id: 'g1', sesiones: 2, tipos: ['tc-r'] }, { id: 'g2', sesiones: 2, tipos: ['tc-y', 'tc-f'] }],
};

async function alumna(page: Page, restantes: [number, number] | null, fechaFin = '2026-08-12') {
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = conSesiones(fixtureSociaLista() as unknown as Record<string, unknown>, [
    { id: 'ses-10', hora: '10:00' }, { id: 'ses-y', hora: '12:00', tipoClaseId: 'tc-y' },
    { id: 'ses-tarde', hora: '10:00', fecha: '2026-08-13', tipoClaseId: 'tc-y' },
  ]);
  f.tiposClase = [['tc-r', 'Reformer'], ['tc-y', 'Yoga'], ['tc-f', 'Pilates Fuerza']]
    .map(([id, nombre]) => ({ id, studioId: 'studio-test', nombre, color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }));
  f.planesTarifa = [PLAN];
  if (restantes) {
    (f.socia as Record<string, unknown>).suscripciones = [{
      id: 'sus-mix', socioId: SOCIO_ID, studioId: 'studio-test', planId: PLAN.id, estado: 'ACTIVA', fechaInicio: '2026-07-13', fechaFin,
      sesionesRestantes: restantes[0] + restantes[1], bolsas: PLAN.repartoSesiones.map((g, i) => ({ ...g, restantes: restantes[i] })),
    }];
  }
  await page.route('**/api/public/studio-data', (r) => json(r, f));
  await page.route((u) => u.pathname === '/api/notifications', (r) => json(r, { items: [], unread: 0 }));
}

test('alumna: ve un saldo por actividad, la fecha y que es un pago único', async ({ page }) => {
  test.setTimeout(150_000);
  await alumna(page, [0, 2]);
  await page.goto(`/portal/${SLUG}/bonos`, { waitUntil: 'domcontentloaded' });
  const cuerpo = page.locator('body');
  await expect(cuerpo).toContainText('Yoga o Pilates Fuerza', { timeout: 60_000 });
  await expect(cuerpo).toContainText('Reformer');
  await expect(cuerpo).toContainText('Pago único · no se renueva');
  await expect(cuerpo).not.toContainText(/al mes|Renovar/i);
  for (const ancho of ANCHOS) await cabe(page, cuerpo, ancho);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/portal/${SLUG}/bonos/sus-mix`, { waitUntil: 'domcontentloaded' });
  await expect(cuerpo).toContainText('Único, no se renueva', { timeout: 30_000 });
  await expect(cuerpo).toContainText('Yoga o Pilates Fuerza');
});

test('alumna: caducado, no se renueva: se compra otro', async ({ page }) => {
  test.setTimeout(90_000);
  await alumna(page, [0, 2], '2026-08-11');
  await page.goto(`/portal/${SLUG}/bonos`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: 'Comprar otro bono' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /Renovar/ })).toHaveCount(0);
});

test('alumna: antes de reservar sabe si le quedan de esa actividad o si el bono caduca antes', async ({ page }) => {
  test.setTimeout(150_000);
  await alumna(page, [0, 2]);
  await page.setViewportSize({ width: 390, height: 844 });
  const cuerpo = page.locator('body');
  await page.goto(`/portal/${SLUG}/reservar/ses-10`, { waitUntil: 'domcontentloaded' });
  await expect(cuerpo).toContainText('Ya has usado las sesiones de tu bono para esta actividad', { timeout: 60_000 });
  await page.goto(`/portal/${SLUG}/reservar/ses-y`, { waitUntil: 'domcontentloaded' });
  await expect(cuerpo).toContainText('Combinado 4', { timeout: 30_000 });
  await expect(cuerpo).not.toContainText('Ya has usado');
  await page.goto(`/portal/${SLUG}/reservar/ses-tarde`, { waitUntil: 'domcontentloaded' });
  await expect(cuerpo).toContainText('Tu bono caduca el 12 de agosto, antes de esta clase', { timeout: 30_000 });
});

test('alumna: la tienda dice qué incluye, qué se comparte y hasta cuándo vale', async ({ page }) => {
  test.setTimeout(90_000);
  await alumna(page, null);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/portal/${SLUG}/comprar`, { waitUntil: 'domcontentloaded' });
  const cuerpo = page.locator('body');
  await expect(cuerpo).toContainText('Combinado 4', { timeout: 60_000 });
  await expect(cuerpo).toContainText('2 de Reformer y 2 de Yoga o Pilates Fuerza');
  await expect(cuerpo).not.toContainText(/sesiones al mes/i);
});
