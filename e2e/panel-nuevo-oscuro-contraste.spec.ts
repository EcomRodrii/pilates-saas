import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir, enOscuro } from './panel-sembrado';
import { ilegibles } from './medir-contraste';

// ─────────────────────────────────────────────────────────────────────────────
// El panel NUEVO en modo oscuro, medido por contraste (WCAG AA: 4,5:1, o 3:1 si
// el texto es grande). `oscuro-contraste.spec.ts` mide el panel de siempre con
// un estudio vacío; este, el panel nuevo (interruptor `panelNuevo`) con el
// estudio sembrado de `panel-sembrado.ts`, que es donde salen sus cifras, sus
// chapas, sus tintes (`fondoTenido`, `TONOS`) y sus vacíos. Mismo medidor
// (`medir-contraste.ts`). Cada pantalla tiene que medir más de 30 textos: un
// barrido que no ha mirado nada no puede dar verde.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 1440, height: 900 } });
test.describe.configure({ timeout: 180_000 });

const json = (r: Route, b: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

async function abrir(page: Page, ruta: string) {
  await enOscuro(page);
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, {
    filtrosClientas: false, importarPegando: false, invitarWhatsApp: false, horarioDesdeImagen: false,
    nivelesConRitmo: false, tarjetaClase: false, panelNuevo: true,
  }));
  await ir(page, ruta);
}

/** Mide hasta que la pantalla tiene texto (o se rinde), y devuelve lo que no llega a AA. */
async function medir(page: Page, nombre: string) {
  let r = await ilegibles(page);
  // Como el guardia de siempre: el `next dev` compila la ruta en la primera petición y,
  // bajo carga, a veces responde con su 404 antes de terminar (se recarga); el esqueleto
  // de carga, en cambio, se espera.
  for (let i = 0; i < 25 && r.medidos <= 30; i++) {
    await page.waitForTimeout(2000);
    if (await page.getByText('Esta página no existe').count()) await page.reload({ waitUntil: 'domcontentloaded' });
    r = await ilegibles(page);
  }
  // Las animaciones de entrada (opacidad) se dejan terminar antes de la medida buena.
  await page.waitForTimeout(800);
  r = await ilegibles(page);
  await page.screenshot({ path: `test-results/oscuro-nuevo-${nombre}.png`, fullPage: true });
  expect(r.medidos, `${nombre}: solo ${r.medidos} textos medidos (¿no llegó a pintarse?)`).toBeGreaterThan(30);
  return r.out.map(m => `${nombre}  ${m.ratio}:1  «${m.texto}»  tinta=${m.color} fondo=${m.fondo}  ${m.clases}`);
}

const PANTALLAS: [string, string][] = [
  ['resumen', 'dashboard'],
  ['clientas', 'clientas'],
  ['ficha-clienta', 'clientas/soc-1'],
  ['cobros', 'cobros'],
  ['paquetes', 'productos'],
  ['informes', 'informes'],
  ['configuracion', 'configuracion'],
  ['modulos', 'explorar-funciones'],
  ['rendimiento', 'rendimiento'],
  ['oportunidades', 'rendimiento?tab=oportunidades'],
  ['autopilot', 'rendimiento?tab=autopilot'],
  ['campanas', 'rendimiento?tab=campanas'],
];

for (const [nombre, ruta] of PANTALLAS) {
  test(`oscuro, panel nuevo: ${nombre} sin texto por debajo de AA`, async ({ page }) => {
    await abrir(page, ruta);
    const malos = await medir(page, nombre);
    expect(malos, 'texto por debajo del contraste mínimo en oscuro').toEqual([]);
  });
}

test('oscuro, panel nuevo: Calendario (Semana, Horario por clase y por cliente) sin texto por debajo de AA', async ({ page }) => {
  await abrir(page, 'calendario');
  const malos = await medir(page, 'calendario-semana');
  await page.getByRole('button', { name: 'Horario', exact: true }).click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Por clase' })).toBeVisible({ timeout: 30_000 });
  malos.push(...await medir(page, 'calendario-horario-clase'));
  await page.getByRole('button', { name: 'Por cliente' }).click();
  malos.push(...await medir(page, 'calendario-horario-alumna'));
  expect(malos, 'texto por debajo del contraste mínimo en oscuro').toEqual([]);
});

// Marco a sangre (`shellNuevo`): sus filas, cabeceras y diálogo copian medidas de claro, y los colores escritos a
// mano dejaron los títulos casi negros sobre el fondo oscuro (1,05:1). Se mide solo Configuración y su diálogo.
async function configuracionAsangre(page: Page, ruta: string) {
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: true }));
  await ir(page, ruta);
  await expect(page.locator('[data-config-raiz][data-sangre] h2').first()).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(800); // el fundido de entrada de la sección
}

async function sinIlegibles(page: Page, raiz: string, donde: string, minimo: number) {
  const r = await ilegibles(page, raiz);
  expect(r.medidos, `${donde}: solo ${r.medidos} textos medidos`).toBeGreaterThan(minimo);
  expect(r.out.map(m => `${donde}  ${m.ratio}:1  «${m.texto}»  tinta=${m.color} fondo=${m.fondo}`)).toEqual([]);
}

const color = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).color);
const ICONO_DE_FILA = '[data-config-raiz] [data-tarjeta-ajuste] li svg';
const TITULO = '[data-config-raiz] #seccion-titulo';

test('oscuro, marco nuevo: Configuración se lee en la sección, el diálogo y una herramienta', async ({ page }) => {
  await enOscuro(page);
  for (const [ruta, minimo] of [['configuracion?tab=reservas', 20], ['configuracion?tab=estudio&abrir=salas', 5], ['configuracion?tab=comunicacion&abrir=avisos-del-movil', 10], ['configuracion?tab=estudio', 10]] as const) {
    await configuracionAsangre(page, ruta);
    await sinIlegibles(page, '[data-config-raiz]', ruta, minimo);
  }
  // El icono no es texto y el medidor no lo ve: va con la tinta del título, no con el gris oscuro de claro.
  expect(await color(page, ICONO_DE_FILA)).toBe(await color(page, TITULO));
  await page.locator('[data-config-raiz] button[aria-haspopup="dialog"][id]').first().click();
  await expect(page.locator('.cajon-modal label').first()).toBeVisible();
  await page.waitForTimeout(800);
  await sinIlegibles(page, '.cajon-modal', 'diálogo', 5);
});

test('claro, marco nuevo: Configuración conserva sus tintas', async ({ page }) => {
  await configuracionAsangre(page, 'configuracion?tab=estudio');
  expect(await color(page, TITULO)).toBe('rgb(16, 16, 16)');
  expect(await color(page, ICONO_DE_FILA)).toBe('rgb(48, 48, 48)');
  expect(await color(page, '[data-config-raiz] [data-tarjeta-ajuste] li .text-muted-foreground')).toBe('rgb(74, 74, 74)');
  await page.locator('[data-config-raiz] button[aria-haspopup="dialog"][id]').first().click();
  expect(await color(page, '.cajon-modal label')).toBe('rgb(16, 16, 16)');
  const cancelar = page.locator('.cajon-modal').getByRole('button', { name: 'Cancelar' });
  expect(await cancelar.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])).toEqual(['rgb(16, 16, 16)', 'rgb(255, 255, 255)']);
  await configuracionAsangre(page, 'configuracion?tab=comunicacion&abrir=avisos-del-movil');
  expect(await color(page, '[data-config-raiz] [role="tab"][aria-selected="false"]')).toBe('rgb(74, 74, 74)');
});
