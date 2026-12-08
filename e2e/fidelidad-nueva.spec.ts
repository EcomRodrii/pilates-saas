import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// Fidelidad con el diseño nuevo. Con CAPTURAS=<carpeta> guarda además las pantallas. Datos inventados.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

const base = `/portal/${SLUG}`;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const premio = (id: string, nombre: string, costeCreditos: number, extra: Record<string, unknown> = {}) =>
  ({ id, studioId: STUDIO_ID, nombre, descripcion: null, costeCreditos, icono: '', activo: true, stock: null, efecto: 'MANUAL', ...extra });
const regla = (id: string, trigger: string, creditos: number) =>
  ({ id, studioId: STUDIO_ID, trigger, nombre: trigger, descripcion: null, creditos, activa: true, topeMensual: null, unidadEuros: null, creadoEn: '2026-08-01T00:00:00Z' });

function datos(canjes: unknown[] = []) {
  const f = fixtureSociaLista() as Record<string, unknown>;
  f.rewardRules = [regla('a', 'ASISTENCIA_CLASE', 10), regla('s', 'SEMANA_COMPLETA', 15), regla('r', 'REFERIDO_AMIGO', 50)];
  f.rewardCatalog = [
    premio('p1', 'Botella del estudio', 100),
    premio('p2', 'Clase suelta', 200, { efecto: 'CLASE_GRATIS' }),
    premio('p3', 'Camiseta', 500),
  ];
  f.levelDefinitions = [
    { id: 'n1', studioId: STUDIO_ID, nombre: 'Inicio', orden: 1, umbralCreditos: 0, color: '#aaa', icono: '1', beneficios: null },
    { id: 'n2', studioId: STUDIO_ID, nombre: 'Constante', orden: 2, umbralCreditos: 400, color: '#bbb', icono: '2', beneficios: null },
  ];
  f.challengeDefinitions = [{ id: 'r1', studioId: STUDIO_ID, nombre: 'Agosto activo', descripcion: 'Doce clases este mes', icono: '', metric: 'CLASES', objetivo: 12, fechaInicio: '2026-08-01', fechaFin: '2026-08-31', creditosRecompensa: 50 }];
  const socia = f.socia as Record<string, unknown>;
  socia.memberCredits = [{ socioId: 'socio-e2e-1', studioId: STUDIO_ID, saldo: 140, totalGanado: 240, totalCanjeado: 100, actualizadoEn: '2026-08-10T00:00:00Z' }];
  socia.rewardRedemptions = canjes;
  return f;
}

const CANJE = { id: 'cj1', studioId: STUDIO_ID, socioId: 'socio-e2e-1', catalogItemId: 'p1', creditosGastados: 100, estado: 'PENDIENTE', creadoEn: '2026-08-11T10:00:00Z', codigo: 'TNT-EJEMPLO' };

async function montar(page: Page, canje = 200) {
  await sembrarSociaLista(page);
  // La app pide la sesión con `?slug=`, que el simulacro común no recoge: sin ella no hay «Invita a una amiga».
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@example.com' })));
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  const n = { canjes: 0 };
  let hechos: unknown[] = [];
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(datos(hechos))));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [] })));
  await page.route('**/api/public/canje', (r) => {
    n.canjes++;
    if (canje === 200) hechos = [CANJE];
    return r.fulfill(json(canje === 200 ? { ok: true, codigo: CANJE.codigo } : { error: 'No tienes créditos suficientes' }, canje));
  });
  return n;
}

async function captura(page: Page, nombre: string) {
  if (!process.env.CAPTURAS) return;
  // Las insignias son diferidas y las hojas entran animadas: foto con todo ya en su sitio.
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
}

test('Inicio enseña el saldo y lleva a canjear; canjear pide confirmación y deja el código a la vista', async ({ page }) => {
  const n = await montar(page);
  await page.goto(base);
  const tarjeta = page.getByTestId('fidelidad-inicio');
  await expect(tarjeta).toContainText('140', { timeout: 60_000 });
  await expect(tarjeta).toContainText('Te faltan 60 créditos para «Clase suelta»');
  await tarjeta.scrollIntoViewIfNeeded();
  await captura(page, '1-inicio');
  await tarjeta.click();

  const premios = page.getByTestId('recompensas');
  await expect(premios).toBeVisible({ timeout: 60_000 });
  await expect(premios.getByRole('button', { name: 'Canjear' })).toHaveCount(1);
  await expect(premios).toContainText('Faltan 360');
  await captura(page, '2-canjear');

  await premios.getByRole('button', { name: 'Canjear' }).click();
  await expect(page.getByText('Gastas 100 créditos y te quedan 40.', { exact: false })).toBeVisible();
  expect(n.canjes).toBe(0);
  await captura(page, '3-confirmar');
  await page.getByRole('dialog').getByRole('button', { name: 'Canjear' }).click();

  await expect(page.getByTestId('mis-canjes')).toContainText('TNT-EJEMPLO', { timeout: 30_000 });
  await expect(page.getByTestId('canje')).toContainText('mar 11 ago');
  expect(n.canjes).toBe(1);
  await page.waitForTimeout(4500); // que se vaya el aviso antes de la foto
  await captura(page, '5-mis-canjes');

  await page.getByRole('tab', { name: 'Cómo ganar' }).click();
  await expect(page.getByTestId('forma-de-ganar')).toHaveCount(3);
  await expect(page.getByTestId('premio-invitar')).toContainText('ganas 50 créditos');
  await captura(page, '4-como-ganar');
  await page.getByRole('tab', { name: 'Retos' }).click();
  await expect(page.getByTestId('retos')).toContainText('Agosto activo');
  await captura(page, '6-retos');
});

test('si el servidor rechaza el canje, se dice y no se pasa a «Mis canjes»', async ({ page }) => {
  const n = await montar(page, 400);
  await page.goto(`${base}/logros`);
  await page.getByTestId('recompensas').getByRole('button', { name: 'Canjear' }).click({ timeout: 60_000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Canjear' }).click();
  await expect(page.getByText('No tienes créditos suficientes')).toBeVisible();
  expect(n.canjes).toBeGreaterThan(0);
  await expect(page.getByTestId('recompensas')).toBeVisible();
  await expect(page.getByTestId('mis-canjes')).toHaveCount(0);
});
