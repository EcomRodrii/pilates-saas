import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE, type Rol } from './manager-sembrado';
import { montar as montarPanel, STUDIO_ID, EQUIPO, STUDIO_ROW, UID } from './panel-sembrado';

// Cobros en el teléfono: lo pendiente y lo cobrado arriba, «Cobrar» como única acción a la vista en la ficha de quien debe
// y el resto en «Más opciones». Las acciones y quién puede usarlas son las de Cobros de siempre. Nada se cobra aquí.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

async function abrir(page: Page, rol: Rol, ruta: string) {
  await montarPanel(page);
  await montar(page, { rol, sobreElPanel: { studioId: STUDIO_ID } });
  if (rol === 'RECEPCION') {
    await page.route('**/rest/v1/studios**', (r) => json(r, { ...STUDIO_ROW, owner_auth_user_id: 'otra-persona' }));
    await page.route('**/rest/v1/instructores**', (r) => json(r, EQUIPO.map((e) => (e.auth_user_id === UID ? { ...e, rol } : e))));
  }
  const cobros: string[] = [];
  page.on('request', (p) => { if (p.method() === 'POST' && /\/api\/(cobros|stripe|recibos)\//.test(p.url())) cobros.push(p.url()); });
  await page.goto(ruta);
  return cobros;
}

for (const rol of ['PROPIETARIO', 'RECEPCION'] as const) for (const ancho of [390, 320]) {
  test(`${rol} a ${ancho}px: pendiente y cobrado, y la ficha de quien debe con «Cobrar» a la vista`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const cobros = await abrir(page, rol, '/cobros?tab=deudas');

    const resumen = page.getByTestId('linea-resumen-cobros');
    await expect(resumen).toContainText('Te deben', { timeout: 60_000 });
    await expect(resumen.getByRole('button', { name: /Te deben/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Nuevo cobro' }).first()).toBeVisible();
    await cabeDeLado(page, 'pendiente');
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/cobros-${rol}-${ancho}.png`, fullPage: true });

    await resumen.getByRole('button', { name: /Cobrado en/ }).tap();
    await expect(page).toHaveURL(/tab=cobrado/);
    await expect(page.getByTestId('cobrado-neto')).toBeVisible();
    await cabeDeLado(page, 'cobrado');
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/cobros-cobrado-${rol}-${ancho}.png`, fullPage: true });

    await resumen.getByRole('button', { name: /Te deben/ }).tap();
    await page.locator('[data-deudora="soc-2"]').getByRole('button', { name: 'Abrir la ficha de Laura Martín' }).tap();
    const ficha = page.getByTestId('ficha-deudora');
    await expect(ficha.getByRole('button', { name: /^Cobrar/ }).first()).toBeVisible();
    await expect(ficha.getByRole('link', { name: 'Escribirle por WhatsApp' })).toHaveCount(0);
    await ficha.getByRole('button', { name: /Más opciones de cobro/ }).tap();
    await expect(page.getByRole('menuitem', { name: /Escribirle por WhatsApp/ })).toBeVisible();
    await page.screenshot({ path: `test-results/capturas-rendimiento/manager-movil/cobros-ficha-${rol}-${ancho}.png` });
    expect(cobros).toEqual([]);
  });
}

test('quien llega desde Manager abre la ficha de esa persona sin buscarla', async ({ page }) => {
  await abrir(page, 'PROPIETARIO', '/cobros?tab=deudas&de=soc-2');
  await expect(page.getByTestId('ficha-deudora')).toContainText('Laura Martín', { timeout: 60_000 });
});

// La pantalla de «Cobros» de Manager, en cada uno de sus estados.
const negocio = (page: Page, responder: (r: import('@playwright/test').Route) => unknown) =>
  page.route((u) => u.pathname === '/api/gestion/negocio', (r) => responder(r));

test('Manager: mientras carga y si falla, lo dice; «Reintentar» trae los saldos', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  let falla = true;
  let soltar = () => {};
  const espera = new Promise<void>((s) => { soltar = s; });
  await negocio(page, async (r) => {
    await espera;
    return falla ? json(r, { error: 'No se ha podido' }, 500) : r.fallback();
  });
  await page.goto('/manager/cobros');
  await expect(page.locator('.gm-cargando')).toBeVisible({ timeout: 60_000 });
  soltar();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  falla = false;
  await page.getByRole('button', { name: 'Reintentar' }).tap();
  await expect(page.getByRole('region', { name: 'Cobrado este mes' })).toContainText(/3\.?240/);
  await expect(page.getByRole('button', { name: /Laura Mena/ })).toContainText(/97,00\s€/);
});

test('Manager: sin deudas lo dice, y no hay a quién cobrar', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  const nada = { hoy: '2026-01-15', ingresos: { hoy: 0, mes: 0, mesPasadoAlDia: 0 }, acumulado: { este: [0], pasado: [0] }, teDeben: 0, enElBanco: 0, deudas: [], ultimos: [] };
  await negocio(page, (r) => json(r, { studioId: 'studio-centro', ...nada }));
  await page.goto('/manager/cobros');
  await expect(page.getByText('Nadie te debe nada')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Cobrar', exact: true })).toHaveCount(0);
});
