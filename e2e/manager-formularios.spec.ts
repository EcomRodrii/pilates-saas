import { test, expect, type Locator, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';

// Creando o editando en el teléfono no hay nada flotando encima de los campos: ni la barra de secciones ni un segundo
// «Atrás». La salida y «Guardar» son los de la propia pantalla, y se pueden tocar. Las pestañas se ven enteras. No se guarda nada.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 180_000 });

// 44 px de CSS. La caja sale de restar coordenadas en coma flotante y puede dar 43,999996: se perdona solo eso.
const TOCABLE = 44 - 1e-5;

async function abrir(page: Page, ruta: string, estudio?: Record<string, unknown>) {
  await montarPanel(page);
  await montar(page, { marcoApagado: true, rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  if (estudio) await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, ...estudio }));
  await page.goto(ruta);
}

const ANCHOS = [390, 375, 320];

/** A cada ancho: dentro de la pantalla a lo ancho, cada uno de estos. */
async function enteros(page: Page, botones: Locator, que: string) {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect(botones.first()).toBeVisible();
    for (const boton of await botones.all()) {
      const caja = (await boton.boundingBox())!;
      expect(caja.x, `${que} a ${ancho}`).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width, `${que} a ${ancho}`).toBeLessThanOrEqual(ancho + 0.5);
    }
    await cabeDeLado(page, `${que} a ${ancho}`);
  }
}

/** A cada ancho: la salida se puede tocar y la hoja no se sale. Después se cierra con ella. */
async function hojaYSalida(page: Page, hoja: Locator, salida: Locator, nombre: string) {
  await expect(hoja).toBeVisible({ timeout: 60_000 });
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect(salida).toBeInViewport();
    expect((await salida.boundingBox())!.height, `${nombre} a ${ancho}`).toBeGreaterThanOrEqual(TOCABLE);
    await cabeDeLado(page, `${nombre} a ${ancho}`);
    await page.screenshot({ path: `test-results/${nombre}-${ancho}.png` });
  }
  await salida.tap();
  await expect(hoja).toBeHidden();
}

async function formularioLimpio(page: Page, formulario: string, guardar: RegExp, nombre: string) {
  const dialogo = page.getByRole('dialog', { name: formulario });
  await expect(dialogo).toBeVisible({ timeout: 60_000 });
  for (const ancho of [390, 375, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Atrás', exact: true })).toHaveCount(0);
    const boton = dialogo.getByRole('button', { name: guardar });
    await expect(boton).toBeInViewport();
    expect((await boton.boundingBox())!.height, `${guardar} a ${ancho}`).toBeGreaterThanOrEqual(TOCABLE);
    await cabeDeLado(page, `${formulario} a ${ancho}`);
    await page.screenshot({ path: `test-results/${nombre}-${ancho}.png` });
  }
}

test('nueva tarifa: sin barra encima y con un solo «volver»', async ({ page }) => {
  await abrir(page, '/productos?tab=planes&nueva=1');
  await formularioLimpio(page, 'Nueva tarifa', /^Crear /, 'nueva-tarifa');
  await expect(page.getByRole('button', { name: /^Volver a / })).toHaveCount(1);
});

test('nuevo producto: lo mismo', async ({ page }) => {
  await abrir(page, '/productos?tab=planes');
  await page.getByRole('button', { name: 'Productos de la caja' }).tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Nuevo producto' }).tap();
  await formularioLimpio(page, 'Nuevo producto', /^Crear producto$/, 'nuevo-producto');
});

test('nuevo cliente: la hoja de Manager, con su cierre', async ({ page }) => {
  await abrir(page, '/clientas');
  await page.getByRole('button', { name: 'Nuevo cliente' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nuevo cliente' });
  await hojaYSalida(page, hoja, hoja.getByRole('button', { name: 'Cancelar' }), 'nuevo-cliente');
});

test('nuevo vídeo: sin barra encima y con la cabecera a mano', async ({ page }) => {
  await abrir(page, '/ondemand');
  await page.getByRole('button', { name: 'Añadir vídeo' }).tap({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Nuevo vídeo' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Atrás', exact: true })).toHaveCount(0);
  for (const nombre of ['Volver', 'Descartar', 'Guardar']) {
    const boton = page.getByRole('button', { name: nombre, exact: true });
    await enteros(page, boton, nombre);
    expect((await boton.boundingBox())!.height, nombre).toBeGreaterThanOrEqual(TOCABLE);
  }
  await page.getByRole('button', { name: 'Descartar', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Añadir vídeo' })).toBeVisible();
});

test('nueva sala: se llega, se ve entera y se cierra', async ({ page }) => {
  await abrir(page, '/configuracion?tab=estudio&abrir=salas');
  await page.getByRole('button', { name: 'Nueva sala' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva sala' });
  await hojaYSalida(page, hoja, hoja.getByRole('button', { name: 'Cerrar' }), 'nueva-sala');
});

test('nueva recompensa: se llega, cabe y se cierra sin guardar', async ({ page }) => {
  // Las recompensas van con un plan que incluye la motivación; sin él solo sale el candado.
  await abrir(page, '/configuracion?tab=motivacion', { plan: 'ESTUDIO', subscription_status: 'active' });
  await page.getByRole('button', { name: 'Nueva recompensa' }).tap({ timeout: 60_000 });
  const dialogo = page.getByRole('dialog', { name: 'Nueva recompensa' });
  await enteros(page, dialogo, 'nueva recompensa');
  const caja = (await dialogo.boundingBox())!;
  expect(caja.y).toBeGreaterThanOrEqual(0);
  expect(caja.y + caja.height).toBeLessThanOrEqual(844);
  await page.keyboard.press('Escape');
  await expect(dialogo).toBeHidden();
});

test('las pestañas de Cobros y de Informes se ven enteras', async ({ page }) => {
  await abrir(page, '/cobros?tab=deudas');
  const cobros = page.getByRole('navigation', { name: 'Secciones de Cobros' });
  await expect(cobros).toBeVisible({ timeout: 60_000 });
  await enteros(page, cobros.getByRole('button'), 'pestañas de Cobros');
  await page.goto('/informes?tab=ingresos');
  const informes = page.getByRole('tablist', { name: 'Temas del informe' });
  await expect(informes).toBeVisible({ timeout: 60_000 });
  await enteros(page, informes.getByRole('tab'), 'pestañas de Informes');
});

// Desde la ficha del teléfono, el bono tiene su pantalla y cada gestión abre la ventana de siempre del panel. No se confirma ninguna.
for (const [accion, ventana] of [['Cambiar de tarifa', 'Cambiar plan'], ['Pausar', 'Pausar la membresía']] as const) {
  test(`bonos en el teléfono: «${accion}» abre su ventana y no escribe nada`, async ({ page }) => {
    await abrir(page, '/manager/hoy');
    await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { ficha: {
      id: 'soc-2', nombre: 'Laura Martín', email: null, telefono: null, proximas: [], ultimas: [],
      planes: [{ id: 'sus-2', nombre: 'Mensual ilimitado', saldo: '—', estado: 'ACTIVA', hasta: null }],
    } }));
    await page.route((u) => u.pathname === '/api/socios/soc-2/pausa', (r) => json(r, { pausas: [], cuotaPorDefecto: null, conMetodo: false }));
    const escrituras: string[] = [];
    page.on('request', (p) => { if (p.method() !== 'GET' && /\/rest\/v1\/(suscripciones|recibos|pausas)/.test(p.url())) escrituras.push(p.url()); });
    await page.goto('/manager/clientes/soc-2');
    const gestionar = page.getByRole('link', { name: 'Gestionar bono o cuota' });
    await expect(gestionar).toBeVisible({ timeout: 60_000 });
    for (const ancho of ANCHOS) {
      await page.setViewportSize({ width: ancho, height: 844 });
      await cabeDeLado(page, `ficha a ${ancho}`);
      await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/ficha-cliente-${ancho}.png`, fullPage: true });
    }
    // La pantalla de antes (sigue siendo la de «Cobros y recibos»), para comparar en el artefacto del CI.
    await page.goto('/clientas/soc-2?pestana=pagos');
    await expect(page.getByRole('button', { name: 'Volver a su ficha' })).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/bonos-antes-390.png', fullPage: true });
    await page.goto('/manager/clientes/soc-2');
    await gestionar.tap();
    const bonos = page.getByTestId('gestion-bonos');
    await expect(bonos.getByRole('heading', { name: 'Bono o cuota' })).toBeVisible({ timeout: 60_000 });
    for (const ancho of ANCHOS) {
      await page.setViewportSize({ width: ancho, height: 844 });
      await cabeDeLado(page, `bonos a ${ancho}`);
      await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/bonos-cliente-${ancho}.png`, fullPage: true });
    }
    // Un solo «Atrás» y sin las pestañas de la ficha de escritorio.
    await expect(page.getByRole('button', { name: 'Atrás' })).toHaveCount(1);
    await expect(page.getByRole('tab')).toHaveCount(0);
    // Las dos de todos los días están a la vista; el resto, en una hoja por grupos.
    await bonos.getByRole('button', { name: 'Más opciones' }).tap();
    const mas = page.getByRole('dialog', { name: 'Más opciones de Mensual ilimitado' });
    await expect(mas.getByRole('button', { name: 'Dar de baja' })).toBeVisible();
    for (const ancho of ANCHOS) {
      await page.setViewportSize({ width: ancho, height: 844 });
      await cabeDeLado(page, `más opciones a ${ancho}`);
      await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/bonos-mas-opciones-${ancho}.png` });
    }
    await mas.getByRole('button', { name: 'Cerrar' }).tap();
    await expect(mas).toBeHidden();
    await bonos.getByRole('button', { name: accion, exact: true }).tap();
    await expect(page.getByRole('dialog', { name: ventana })).toBeVisible({ timeout: 60_000 });
    expect(escrituras).toEqual([]);
  });
}

// Lo que la primera versión de la pantalla perdía: la clase fija tras cambiar de cuota, la pausa abierta y Reactivar.
const cuotaDe = (id: string, estado: string) => ({ id, studio_id: STUDIO_ID, socio_id: 'soc-2', plan_id: 'pl-mensual', estado, fecha_inicio: '2026-01-01', fecha_fin: '2099-01-01', sesiones_restantes: null, stripe_subscription_id: null });
const PAUSA = { id: 'pau-1', estado: 'ACTIVA', desde: '2026-01-01', hasta: null, finalizadaEl: null, cuotaMensual: null, cobroAutomatico: false };

async function bonos(page: Page, filas: () => unknown[], pausas: unknown[] = []) {
  await abrir(page, '/manager/hoy');
  await page.route('**/rest/v1/suscripciones**', (r) => json(r, filas()));
  await page.route((u) => u.pathname === '/api/socios/soc-2/pausa', (r) => json(r, { pausas, cuotaPorDefecto: null, conMetodo: false }));
  await page.goto('/clientas/soc-2?pestana=pagos&vista=bonos');
  await expect(page.getByTestId('gestion-bonos')).toBeVisible({ timeout: 60_000 });
}

test('bonos en el teléfono: tras cambiar de cuota sigue saliendo «¿Le das una clase fija?»', async ({ page }) => {
  let nueva = '';
  await bonos(page, () => (nueva ? [cuotaDe('sus-2', 'CANCELADA'), cuotaDe(nueva, 'ACTIVA')] : [cuotaDe('sus-2', 'ACTIVA')]));
  // DESPUÉS de montar: registrado antes, el comodín de `/api/**` del arnés gana y este doble no se usa nunca.
  await page.route('**/api/suscripciones/asignar', (r) => {
    const cuerpo = JSON.parse(r.request().postData() || '{}') as { suscripcion: { id: string }; reciboCuota: Record<string, unknown> | null };
    nueva = cuerpo.suscripcion.id;
    return json(r, { yaHecho: false, reciboCuota: cuerpo.reciboCuota && { ...cuerpo.reciboCuota, suscripcionId: nueva }, reciboMatricula: null, matriculaEximida: false });
  });
  await page.getByRole('button', { name: 'Cambiar de tarifa' }).tap();
  await page.getByTestId('dialogo-asignar-plan').getByRole('button', { name: /^Mensual ilimitado/ }).tap();
  await expect(page.getByRole('dialog', { name: '¿Le das una clase fija?' })).toBeVisible({ timeout: 60_000 });
  // No vale con que asome: la cuota de antes tiene que haber pasado a «Anteriores» y la pregunta seguir ahí.
  await expect(page.getByText('Anteriores (1)')).toBeVisible();
  await expect(page.getByRole('dialog', { name: '¿Le das una clase fija?' })).toBeVisible();
});

test('bonos en el teléfono: una pausa abierta se ve una vez y se puede cambiar y terminar', async ({ page }) => {
  await bonos(page, () => [cuotaDe('sus-2', 'PAUSADA'), { ...cuotaDe('sus-9', 'ACTIVA'), plan_id: 'pl-bono10', sesiones_restantes: 4 }], [PAUSA]);
  const pausa = page.getByTestId('estado-pausa');
  await expect(pausa).toHaveCount(1);
  await expect(pausa.getByRole('button', { name: 'Cambiar' })).toBeVisible();
  await expect(pausa.getByRole('button', { name: 'Terminar pausa' })).toBeVisible();
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/bonos-pausa-390.png', fullPage: true });
});

test('bonos en el teléfono: una cuota cancelada ofrece «Reactivar»', async ({ page }) => {
  await bonos(page, () => [cuotaDe('sus-2', 'CANCELADA')]);
  await expect(page.getByTestId('bono-anterior').getByRole('button', { name: 'Reactivar' })).toBeVisible();
  await page.screenshot({ path: 'test-results/capturas-rendimiento/manager-movil/bonos-reactivar-390.png', fullPage: true });
});
