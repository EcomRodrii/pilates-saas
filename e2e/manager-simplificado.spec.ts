import { test, expect, type Page } from '@playwright/test';
import { clase, json, montar } from './manager-sembrado';

// Manager móvil simplificado: Clientes, añadir persona, volver sin salir de Manager y ningún desplazamiento
// horizontal de 320 a 768. Las capturas van a la carpeta que CI publica como artefacto (datos inventados).

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const NOMBRE_LARGO = 'María de los Ángeles Fernández-Villaverde Santamaría';

async function sembrarClientes(page: Page) {
  const reservas: Array<Record<string, unknown>> = [];
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => {
    const b = r.request().postDataJSON() as { id?: string; sesionId?: string };
    if (b.id) {
      return json(r, { ficha: {
        id: b.id, nombre: NOMBRE_LARGO, email: 'una.direccion.de.correo.muy.larga@example.com', telefono: '600000000',
        proximas: [{ sesionId: 'c-futura', inicio: new Date(Date.now() + 3 * 3_600_000).toISOString(), clase: 'Reformer', enEspera: false }],
      } });
    }
    const clientes = [{ id: 's1', nombre: NOMBRE_LARGO }, { id: 's2', nombre: 'Noa P.' }];
    if (!b.sesionId) return json(r, { clientes });
    return json(r, { clientes: [
      { ...clientes[0], cobertura: { texto: 'Bono 10 clases · le quedan 3', sinCobertura: false } },
      { ...clientes[1], cobertura: { texto: 'No tiene bono ni cuota', sinCobertura: true } },
    ] });
  });
  await page.route((u) => u.pathname === '/api/reservas/crear', (r) => {
    reservas.push(r.request().postDataJSON() as Record<string, unknown>);
    return json(r, { ok: true, estado: 'CONFIRMADA' });
  });
  return reservas;
}

const foto = async (page: Page, nombre: string) => {
  // Que la hoja o la pantalla hayan terminado de entrar antes de capturar.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  await page.screenshot({ path: `test-results/seo-evidencia/manager/${nombre}.png` });
};

async function sinDesbordar(page: Page, donde: string) {
  const medidas = await page.evaluate(() => {
    const hoja = document.querySelector('dialog[open]');
    return [document.documentElement, ...(hoja ? [hoja, ...hoja.querySelectorAll('.gm-formulario, .gm-anadir-hoja')] : [])]
      .map((e) => e.scrollWidth - e.clientWidth);
  });
  expect(Math.max(...medidas), donde).toBeLessThanOrEqual(0);
}

test('clientes: lista, ficha ligera y volver sin salir de Manager', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  await sembrarClientes(page);
  await page.goto('/manager/hoy');
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Clientes' }).tap({ timeout: 60_000 });
  await page.getByRole('link', { name: NOMBRE_LARGO }).tap();
  await expect(page.getByRole('link', { name: /Llamar/ })).toHaveAttribute('href', 'tel:600000000');
  await sinDesbordar(page, 'ficha');
  await foto(page, 'ficha-390');
  await page.getByRole('button', { name: 'Atrás' }).tap();
  await expect(page).toHaveURL(/\/manager\/clientes$/);
  // Nada de nombres ni contactos en el dispositivo.
  const guardado = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(guardado).not.toContain('Villaverde');
  expect(guardado).not.toContain('600000000');
});

test('una ficha abierta directamente: «Atrás» se queda en Manager', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await sembrarClientes(page);
  await page.goto('/manager/clientes/s1');
  await page.getByRole('button', { name: 'Atrás' }).tap({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/manager\/hoy$/);
});

test('instructora: «Clientes» son los de sus clases y no puede «Añadir persona»', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR', clases: [clase('c-futura', 180)] });
  const pedido: string[] = [];
  page.on('request', (p) => { pedido.push(new URL(p.url()).pathname); });
  await page.route('**/api/portal/instructora/alumnas', (r) => json(r, { alumnas: [] }));
  await page.goto('/manager/clase/c-futura');
  await expect(page.getByTestId('resumen-lista').or(page.getByText('Nadie ha reservado'))).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Añadir persona' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Clientes' }).tap();
  await expect(page.getByText('Los de tus clases')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Todavía no hay clientes en tus clases')).toBeVisible();
  // Su lista sale de su ruta, acotada en el servidor; la del equipo no se pide.
  expect(pedido).toContain('/api/portal/instructora/alumnas');
  expect(pedido.filter((ruta) => ruta.startsWith('/api/gestion/clientes'))).toEqual([]);
});

test('añadir persona: solo con bono o cuota, sin vender nada, y un doble toque no duplica', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  const reservas = await sembrarClientes(page);
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Añadir persona' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Añadir persona' });
  await expect(hoja.getByRole('button', { name: /Noa P\./ })).toBeDisabled();
  await sinDesbordar(page, 'añadir persona');
  await foto(page, 'anadir-390');
  await hoja.getByRole('button', { name: /María de los Ángeles/ }).dblclick();
  await expect(page.getByRole('status').filter({ hasText: 'dentro' })).toBeVisible();
  expect(reservas).toHaveLength(1);
  expect(reservas[0]).toMatchObject({ sesionId: 'c-futura', socioId: 's1', avisar: true, soloConCobertura: true });
  expect(reservas[0]).not.toHaveProperty('claseSuelta');
});

test('agenda: al volver de una clase sigue en su pestaña y en el día que se miraba', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  await page.goto('/manager/agenda');
  const semana = page.getByRole('group', { name: 'Semana' });
  await page.getByRole('button', { name: 'Semana siguiente' }).tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Semana anterior' }).tap();
  const elegido = await semana.locator('[aria-pressed="true"]').getAttribute('aria-label');
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Más' }).tap();
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Agenda' }).tap();
  await expect(semana.locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', elegido!);
  const clases = page.getByTestId('clase-manager');
  if (await clases.count()) {
    await clases.first().tap();
    await expect(page).toHaveURL(/\/manager\/clase\//);
    await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Agenda' })).toHaveAttribute('aria-current', 'page');
  }
});

for (const ancho of [320, 375, 390, 430, 768]) {
  test(`a ${ancho} px nada se sale de lado`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: ancho === 768 ? 1024 : 667 });
    await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180, { tipo: 'Reformer avanzado con suspensión y movilidad', sala: 'Sala grande de la planta de arriba' })] });
    await sembrarClientes(page);
    // Las opciones de la hoja «Nueva clase», con nombres largos: sin ellas la hoja solo enseña el aviso de carga.
    await page.route((u) => u.pathname === '/api/gestion/clase', (r) => json(r, {
      tipos: [{ id: 't1', nombre: 'Reformer avanzado con suspensión y movilidad', duracionMin: 50 }],
      salas: [{ id: 'sa1', nombre: 'Sala grande de la planta de arriba' }],
      instructoras: [{ id: 'i1', nombre: NOMBRE_LARGO }],
    }));
    for (const [ruta, listo] of [['hoy', 'Hoy'], ['agenda', 'Nueva clase'], ['clientes', NOMBRE_LARGO], ['clientes/s1', 'Llamar'], ['buscar', 'Busca clientes y clases'], ['mas', 'Abrir el panel completo'], ['ajustes', 'Borrar mi cuenta'],
      ['cobros', 'Laura Mena'], ['informes', 'Cobrado por mes'], ['equipo', 'Ana Ferrer'], ['equipo/m1', 'Llamar']] as const) {
      await page.goto(`/manager/${ruta}`);
      await expect(page.getByText(listo).first()).toBeVisible({ timeout: 60_000 });
      await sinDesbordar(page, ruta);
      await foto(page, `${ruta.replace('/', '-')}-${ancho}`);
    }
    await page.goto('/manager/agenda');
    await page.getByRole('button', { name: 'Nueva clase' }).tap();
    const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
    await expect(hoja.getByLabel('Hora')).toBeVisible();
    await sinDesbordar(page, 'nueva clase');
    await foto(page, `nueva-clase-${ancho}`);
  });
}
