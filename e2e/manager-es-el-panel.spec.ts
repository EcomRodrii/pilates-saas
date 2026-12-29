import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE, type Rol } from './manager-sembrado';
import { ir, montar as montarPanel, STUDIO_ID, EQUIPO, STUDIO_ROW, UID } from './panel-sembrado';

// En un teléfono, `admin.tentare.app` ES Tentare Manager, en las direcciones de siempre (`lib/gestion/direcciones.ts`):
//
//   1. Una dirección del panel pinta su pantalla de Manager y no cambia; recargar y «atrás» se quedan en ella.
//   2. Lo que pedía quien enlazó no se pierde: una clase, un día, una clase nueva, un cliente nuevo, una decisión.
//   3. Un estudio nuevo entra por su bienvenida y, hasta la primera reserva, «Hoy» lleva a acabar de montarlo.
//   4. Lo que Manager no tiene no se ofrece; si un enlace lleva allí, lo pone el panel con la misma barra, y se vuelve.
//   5. Recepción cobra sin ver el negocio.
//   6. En el ordenador, el panel de siempre; y la dirección de una clase abre su calendario.
//
// Cada rol, pantalla a pantalla: `manager-por-rol.spec.ts`.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

const hoy = (page: Page) => page.getByRole('heading', { name: 'Hoy', level: 1 });
const panelDeAntes = (page: Page) => page.locator('[data-panel-contenido]');

test('una dirección del panel pinta su pantalla de Manager y no cambia; recargar y «atrás» se quedan', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/dashboard');
  await expect(hoy(page)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('link', { name: 'Pon en marcha tu estudio' })).toHaveCount(0);

  await page.getByTestId('clase-manager').first().tap();
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 60_000 });
  await expect(page).toHaveURL(/\/calendario\/clase\/c-ahora$/);
  await page.reload();
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 60_000 });
  await page.goBack();
  await expect(hoy(page)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/dashboard$/);

  // Una dirección de Manager guardada en favoritos va a la del panel: hay una sola.
  await page.goto('/manager/agenda');
  await expect(page).toHaveURL(/\/calendario$/);
  await expect(panelDeAntes(page)).toHaveCount(0);
  expect(registro.sinSembrar).toEqual([]);
});

test('lo que pedía quien enlazó no se pierde', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { clientes: [] }));
  await page.route((u) => u.pathname === '/api/gestion/cliente', (r) => json(r, { pideApellidos: false, pideMayoriaDeEdad: false }));
  await page.route((u) => u.pathname === '/api/gestion/clase', (r) => json(r, { tipos: [{ id: 't1', nombre: 'Reformer', duracionMin: 50 }], salas: [], instructoras: [] }));
  const hoja = page.locator('dialog[open]');

  // Una clase.
  await page.goto('/calendario?sesion=c-ahora');
  await expect(page).toHaveURL(/\/calendario\/clase\/c-ahora$/);
  await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 60_000 });

  // Una clase nueva: cerrada, no vuelve a abrirse al recargar.
  await page.goto('/calendario?nueva=1');
  await expect(hoja).toBeVisible({ timeout: 60_000 });
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(hoja).toHaveCount(0);
  await expect(page).toHaveURL(/\/calendario$/);

  // Un cliente nuevo, con el nombre que ya se había escrito.
  await page.goto('/clientas?nuevo=1&nombre=Laura');
  await expect(hoja.getByLabel('Nombre', { exact: true })).toHaveValue('Laura', { timeout: 60_000 });
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(page).toHaveURL(/\/clientas$/);

  // Una decisión del Inicio, la de los correos: a su pantalla.
  await page.goto('/dashboard#decidir-reservas');
  await expect(page).toHaveURL(/\/manager\/por-aprobar$/, { timeout: 60_000 });
});

test('un estudio nuevo: entra por su bienvenida y, hasta la primera reserva, «Hoy» lleva a acabar de montarlo', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', alta: 'bienvenida' });
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/primeros-pasos$/, { timeout: 60_000 });

  await montar(page, { rol: 'PROPIETARIO', alta: 'pasos' });
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Pon en marcha tu estudio' })).toHaveAttribute('href', '/primeros-pasos', { timeout: 60_000 });
});

test('lo que Manager no tiene lo pone el panel con la misma barra, y se vuelve por donde se vino', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: true, sobreElPanel: { studioId: STUDIO_ID } });
  await page.route((u) => u.pathname === '/api/mensajeria/conversaciones', (r) => json(r, { conversaciones: [{ sin_leer: true }, { sin_leer: false }] }));
  await page.goto('/dashboard');
  await page.getByRole('link', { name: '1 conversación sin leer' }).tap({ timeout: 60_000 });

  // A la conversación, no a la pestaña de notificaciones.
  await expect(page).toHaveURL(/\/mensajeria\?tab=conversaciones$/, { timeout: 60_000 });
  await expect(panelDeAntes(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('tab', { name: /^Conversaciones/ })).toHaveAttribute('aria-selected', 'true');
  const barra = page.getByRole('navigation', { name: 'Secciones' });
  await expect(barra).toHaveCount(1);
  await expect(barra).toBeVisible();
  // La barra lleva a las direcciones del panel, no a otra parte.
  expect(await barra.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['/dashboard', '/calendario', '/clientas', '/cobros', '/manager/mas']);
  // Marca de dónde se viene: a los mensajes se llega desde «Hoy».
  await expect(barra.getByRole('link', { name: 'Hoy' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('aside[data-panel-menu]:visible'), 'el menú del ordenador').toHaveCount(0);
  await cabeDeLado(page, 'mensajes');

  await page.getByRole('button', { name: 'Atrás', exact: true }).tap();
  await expect(hoy(page)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('«Hoy» dice lo que decía el Inicio: una integración caída y el acuerdo por aceptar, solo a la propietaria', async ({ page }) => {
  const sembrar = async (rol: Rol) => {
    await montar(page, { rol });
    await page.route((u) => u.pathname === '/api/estudio/dpa/estado', (r) => json(r, { pendiente: rol === 'PROPIETARIO' }));
    await page.route('**/rest/v1/integraciones**', (r) => json(r, [{ tipo: 'WHATSAPP', activo: true, ultimo_ok_en: '2026-01-02T10:00:00Z', ultimo_error: 'caducado', ultimo_error_en: '2026-01-03T10:00:00Z' }]));
    await page.goto('/dashboard');
    await expect(hoy(page)).toBeVisible({ timeout: 60_000 });
  };
  await sembrar('PROPIETARIO');
  const caja = page.getByRole('region', { name: 'Tu estudio' });
  await expect(caja.getByRole('link', { name: 'WhatsApp Business ha dejado de funcionar' })).toHaveAttribute('href', /^\/configuracion/, { timeout: 60_000 });
  await expect(caja.getByRole('link', { name: 'Acuerdo de encargo de datos por aceptar' })).toHaveAttribute('href', '/configuracion/proteccion-datos');
  await cabeDeLado(page, 'avisos del estudio');
  await sembrar('RECEPCION');
  await expect(caja).toHaveCount(0);
});

// Un token caducado o mala red no devuelven el diseño antiguo.
test('sin poder leer los ajustes del estudio sale el mismo panel, no el de antes', async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { error: 'No autorizado' }, 401));
  await ir(page, 'festivos');
  await expect(panelDeAntes(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeVisible();
  await expect(page.locator('.panel-app[data-shell-nuevo]')).toBeVisible();
});

// A donde llevan los avisos y los correos y Manager no tiene: con la barra debajo y sin nada que se salga.
const DEL_PANEL = ['rendimiento', 'citas', 'mensajeria', 'productos?tab=estadisticas', 'apps', 'configuracion?tab=avisos', 'festivos', 'migracion'];
for (const [i, rutas] of [DEL_PANEL.filter((_, n) => n % 2 === 0), DEL_PANEL.filter((_, n) => n % 2 === 1)].entries()) {
  test(`las pantallas del panel caben en el teléfono con la misma barra (${i + 1} de 2)`, async ({ page }) => {
    expect(rutas.length).toBeGreaterThan(3);
    await montarPanel(page);
    await montar(page, { rol: 'PROPIETARIO', sobreElPanel: { studioId: STUDIO_ID } });
    const cortadas: string[] = [];
    for (const ruta of rutas) {
      await ir(page, ruta);
      await expect(panelDeAntes(page), ruta).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole('navigation', { name: 'Secciones' }), ruta).toBeVisible();
      await expect(page.locator('aside[data-panel-menu]:visible'), ruta).toHaveCount(0);
      for (const ancho of [390, 320]) {
        await page.setViewportSize({ width: ancho, height: 844 });
        await cabeDeLado(page, ruta).catch(() => cortadas.push(`${ruta} a ${ancho}`));
      }
    }
    expect(cortadas).toEqual([]);
  });
}

test('recepción cobra: su «Cobros» es quién debe, sin las cifras del negocio', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION' });
  await page.goto('/cobros');
  await expect(page).toHaveURL(/\/cobros\?tab=deudas$/, { timeout: 60_000 });
  expect(registro.llamadas.filter((l) => l.startsWith('negocio'))).toEqual([]);
});

for (const rol of ['RECEPCION', 'PROPIETARIO'] as const) test(`${rol}: en la pantalla de «Cobros» la pestaña está marcada y no hay «Atrás»`, async ({ page }) => {
  await montarPanel(page);
  await montar(page, { rol, sobreElPanel: { studioId: STUDIO_ID } });
  if (rol === 'RECEPCION') {
    // El panel sembrado entra como propietaria: hay que decir el papel también a lo que él lee.
    await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, owner_auth_user_id: 'otra-persona' }));
    await page.route('**/rest/v1/instructores**', (r) => json(r, EQUIPO.map((e) => (e.auth_user_id === UID ? { ...e, rol } : e))));
  }
  await page.goto('/cobros?tab=deudas');
  await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Cobros' })).toHaveAttribute('aria-current', 'page', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Atrás', exact: true })).toHaveCount(0);
});

const FICHA = { id: 's1', nombre: 'Laura Mena', pila: 'Laura', apellidos: 'Mena', telefono: '600000000', email: 'laura@example.com', proximas: [], planes: [], ultimas: [] };
const fila = (id: string, texto: string, extra: Record<string, unknown> = {}) => ({
  id, studio_id: 'studio-centro', socio_id: 's1', texto, tipo: 'NOTA', creado_en: '2026-01-10T10:00:00Z', autor_uid: 'u-manager-1', visibilidad: 'EQUIPO', fijada: false, editada_en: null, ...extra,
});

for (const rol of ['PROPIETARIO', 'RECEPCION'] as Rol[]) {
  test(`notas del equipo (${rol}): se leen las que le tocan, se escribe una y se borra la suya`, async ({ page }) => {
    await montar(page, { rol });
    await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { ficha: FICHA }));
    const notas = [fila('n1', 'Prefiere la fila del fondo'), fila('n2', 'Hablar del precio', { autor_uid: 'otra', visibilidad: 'PRIVADA' })];
    const escrito: unknown[] = [];
    await page.route('**/rest/v1/notas_internas**', (r) => {
      const metodo = r.request().method();
      const unaSola = r.request().headers().accept?.includes('vnd.pgrst.object');
      if (metodo === 'GET') return json(r, notas);
      if (metodo === 'DELETE') { const [n] = notas.splice(notas.findIndex((x) => x.id === new URL(r.request().url()).searchParams.get('id')?.replace('eq.', '')), 1); return json(r, unaSola ? n : [n]); }
      const cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      escrito.push(cuerpo);
      const nueva = fila(String(cuerpo.id), String(cuerpo.texto), { visibilidad: cuerpo.visibilidad });
      notas.unshift(nueva);
      return json(r, unaSola ? nueva : [nueva], 201);
    });
    await page.goto('/clientas/s1');
    const caja = page.getByRole('region', { name: 'Notas' });
    await expect(caja).toContainText('Prefiere la fila del fondo', { timeout: 60_000 });
    // Una privada de otra persona, solo la propietaria (la base tampoco se la manda a nadie más).
    await expect(caja.getByText('Hablar del precio')).toHaveCount(rol === 'PROPIETARIO' ? 1 : 0);

    await caja.getByRole('button', { name: 'Añadir' }).tap();
    const hoja = page.locator('dialog[open]');
    await hoja.getByLabel('Nota').fill('Viene con su hermana');
    await cabeDeLado(page, 'nueva nota');
    await hoja.getByRole('button', { name: 'Guardar' }).tap();
    await expect(caja).toContainText('Viene con su hermana');
    expect(escrito).toEqual([expect.objectContaining({ socio_id: 's1', texto: 'Viene con su hermana', visibilidad: 'EQUIPO' })]);

    await caja.getByRole('button', { name: /Viene con su hermana/ }).tap();
    await hoja.getByRole('button', { name: 'Borrar' }).tap();
    await hoja.getByRole('button', { name: 'Borrar' }).tap();
    await expect(caja.getByText('Viene con su hermana')).toHaveCount(0);
  });
}

test.describe('en el ordenador', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

  test('el panel de siempre, y la dirección de una clase abre su calendario', async ({ page }) => {
    await montarPanel(page);
    await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: true }));
    await page.goto('/dashboard');
    await expect(page.locator('aside[data-panel-menu]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.gm-barra-fija:visible')).toHaveCount(0);
    const r = await page.request.get('/calendario/clase/abc', { maxRedirects: 0 });
    expect(new URL(r.headers().location, 'http://localhost').search).toBe('?sesion=abc');
  });

  test('sin poder leer los ajustes del estudio sale el panel vigente, no el de antes', async ({ page }) => {
    await montarPanel(page);
    await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { error: 'No autorizado' }, 401));
    await ir(page, 'festivos');
    await expect(page.locator('.panel-app[data-shell-nuevo]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('aside[data-panel-menu]')).toBeVisible();
  });
});
