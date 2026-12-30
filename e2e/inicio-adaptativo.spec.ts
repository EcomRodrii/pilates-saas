import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// El Inicio adaptativo (`INICIO_ADAPTATIVO`): una portada que cambia con el momento del estudio. Con el interruptor apagado
// no existe (lo cubre `resumen-nuevo.spec.ts`). Aquí: estudio en marcha, estudio vacío que se está preparando, y que aparcar
// una tarjeta la quita solo si el servidor la guarda.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid' });

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

async function preparar(page: Page, o: { vacio?: boolean; falla?: boolean; puedeReservar?: unknown; edicion?: Record<string, string> } = {}) {
  await montar(page);
  // Después de `montar`: ganan a sus comodines.
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, {
    filtrosClientas: false, importarPegando: false, invitarWhatsApp: false, horarioDesdeImagen: false,
    nivelesConRitmo: false, tarjetaClase: false, panelNuevo: true, shellNuevo: true, inicioAdaptativo: true,
  }));
  await page.route((u) => u.pathname === '/api/onboarding/puede-reservar', (r) => json(r, o.puedeReservar ?? { estado: 'SI' }));
  const aparcadas: Record<string, unknown> = {};
  await page.route((u) => u.pathname === '/api/inicio', (r) => {
    if (r.request().method() === 'GET') {
      return json(r, { aparcadas, edicion: o.edicion ?? { slug: 'invierno-26', nombre: 'Edición de prueba', href: '/edicion/invierno-26', marca: 'Tentare Edición', periodo: 'de prueba', lema: 'Novedades de prueba' } });
    }
    if (o.falla) return json(r, { error: 'no' }, 500);
    const { tarjeta, accion } = r.request().postDataJSON() as { tarjeta: string; accion: string };
    aparcadas[tarjeta] = { hasta: null, por: 'e2e', en: new Date().toISOString() };
    return json(r, { ok: true, accion });
  });
  // La vista de la app es el portal de verdad en un marco: aquí basta con que responda.
  await page.route((u) => u.pathname.startsWith('/portal/'), (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="margin:0;font:16px sans-serif;padding:24px">App del estudio</body>' }));
  if (o.vacio) {
    for (const t of ['instructores', 'socios', 'planes_tarifa', 'suscripciones', 'tipos_clase', 'sesiones', 'reservas', 'recibos']) {
      await page.route(`**/rest/v1/${t}**`, (r) => json(r, []));
    }
    await page.route((u) => u.pathname === '/api/calendario', (r) => json(r, { sesiones: [], reservas: [], salas: [], instructores: [] }));
  }
}

const home = (page: Page) => page.locator('[data-inicio-adaptativo]');

test('estudio en marcha: cifras, su app y el detalle plegado; sin agenda ni bandeja', async ({ page }) => {
  await preparar(page);
  await ir(page, 'dashboard');
  await expect(home(page)).toHaveAttribute('data-momento', 'en-marcha');
  await expect(home(page).getByRole('heading', { level: 1 })).toBeVisible();
  await expect(home(page).getByRole('region', { name: 'Hoy en el estudio' })).toHaveCount(0);
  await expect(home(page).getByRole('region', { name: 'Últimos 30 días' })).toBeVisible();
  await expect(page.getByTestId('vista-de-tu-app')).toBeVisible();
  await expect(home(page).getByRole('region', { name: 'Requiere tu atención' })).toHaveCount(0);
  await expect(home(page).locator('[data-resumen-mas]')).not.toHaveAttribute('open', '');
});

test('estudio vacío: enseña su app y lo que falta, seis tarjetas y «Ver las N»', async ({ page }) => {
  await preparar(page, { vacio: true, puedeReservar: { estado: 'NO', motivo: 'SIN_PLANES' } });
  await ir(page, 'dashboard');
  await expect(home(page)).toHaveAttribute('data-momento', 'configurando');
  await expect(page.getByTestId('vista-de-tu-app').locator('iframe')).toHaveAttribute('name', 'tentare-solo-mirar');
  const configurar = home(page).getByRole('region', { name: 'Continúa preparando tu estudio' });
  await expect(configurar).toBeVisible();
  await expect(configurar.getByRole('listitem')).toHaveCount(6);
  await configurar.getByRole('button', { name: /^Ver las \d+$/ }).click();
  expect(await configurar.getByRole('listitem').count()).toBeGreaterThan(6);
});

test('descartar una tarjeta la quita', async ({ page }) => {
  await preparar(page);
  await ir(page, 'dashboard');
  const tarjeta = home(page).locator('[data-bloque-edicion="invierno-26"]');
  await expect(tarjeta).toBeVisible();
  await tarjeta.getByRole('button', { name: /^Descartar/ }).click();
  await expect(tarjeta).toHaveCount(0);
});

test('si el servidor no la guarda, la tarjeta vuelve y se dice', async ({ page }) => {
  await preparar(page, { falla: true });
  await ir(page, 'dashboard');
  const tarjeta = home(page).locator('[data-bloque-edicion="invierno-26"]');
  await tarjeta.getByRole('button', { name: /^Descartar/ }).click();
  await expect(home(page).getByRole('alert')).toBeVisible();
  await expect(tarjeta).toBeVisible();
});

test('la recomendación se anuncia en grande y se puede descartar', async ({ page }) => {
  await preparar(page);
  await ir(page, 'dashboard');
  const anuncio = home(page).getByRole('complementary', { name: 'Recomendación' });
  await expect(anuncio).toContainText('¿Sabías que');
  const id = await anuncio.getAttribute('data-recomendacion');
  await anuncio.getByRole('button', { name: /^Descartar/ }).click();
  await expect(home(page).locator(`[data-recomendacion="${id}"]`)).toHaveCount(0);
});

const BAJA = { id: 'bi-1', instructora: 'Laura Martín', clase: 'Reformer', inicio: '2026-09-18T08:00:00Z', antelacionMinutos: 180, motivo: 'Un imprevisto' };

async function sembrarPendiente(page: Page, id: string) {
  await page.route((u) => u.pathname === '/api/equipo/bajas-instructora', (r) => json(r, { bajas: [BAJA] }));
  await page.route((u) => u.pathname === '/api/estado-estudio', (r) => json(r, {
    aplica: true, nDecidir: 1, titulo: 'Una cosa espera tu visto bueno', decidir: [{ id, n: 1, texto: 'x', href: null }], enMarcha: [], resuelto: [],
  }));
}

test('lo pendiente se decide en su pantalla: un aviso antiguo al Inicio lleva a Calendario y abre el lateral', async ({ page }) => {
  await preparar(page);
  await sembrarPendiente(page, 'bajasPorRevisar');
  await ir(page, 'dashboard#decidir-bajas-equipo');
  await expect(page).toHaveURL(/\/calendario/);
  await expect(page.getByRole('dialog', { name: 'Por decidir' }).getByTestId('bajas-por-revisar')).toContainText('Laura Martín');
});

test('en Calendario solo hay un aviso pequeño; las decisiones salen al pulsarlo', async ({ page }) => {
  await preparar(page);
  await sembrarPendiente(page, 'bajasPorRevisar');
  await ir(page, 'calendario');
  await expect(page.getByTestId('bajas-por-revisar')).toHaveCount(0);
  await page.locator('[data-decisiones="/calendario"]').click();
  await expect(page.getByRole('dialog', { name: 'Por decidir' }).getByTestId('bajas-por-revisar')).toBeVisible();
});

test('una plaza por dar: sale con lo pendiente del Calendario y abre su clase', async ({ page }) => {
  await preparar(page);
  await page.route((u) => u.pathname === '/api/estado-estudio', (r) => json(r, {
    aplica: true, nDecidir: 1, titulo: 'Una cosa espera tu visto bueno', enMarcha: [], resuelto: [],
    decidir: [{ id: 'plazasPorDar', n: 1, href: '/calendario?sesion=ses-3', sesionId: 'ses-3', texto: 'Una clase con plaza libre y gente en lista de espera: la plaza la das tú' }],
  }));
  await ir(page, 'calendario');
  await page.locator('[data-decisiones="/calendario"]').click();
  const lateral = page.getByRole('dialog', { name: 'Por decidir' });
  await expect(lateral.getByTestId('plazas-por-dar')).toContainText('la plaza la das tú');
  const saltaA = page.evaluate(() => new Promise<string>((listo) => {
    window.addEventListener('tentare:calendario-saltar-a-clase', (e) => listo((e as CustomEvent<string>).detail), { once: true });
  }));
  await lateral.getByRole('button', { name: 'Ver la clase' }).click();
  expect(await saltaA).toBe('ses-3');
  await expect(lateral).toBeHidden();
  await expect(page.getByTestId('ficha-clase-cabeza')).toBeVisible();
});

test('en Cobros, lo mismo con las de dinero', async ({ page }) => {
  await preparar(page);
  await sembrarPendiente(page, 'penalizacionesPorAprobar');
  await page.route('**/rest/v1/penalizaciones**', (r) => json(r, [{ id: 'pen-1', socio_id: 'soc-1', importe: 12, tipo: 'NO_SHOW', detectada_en: '2026-09-10T09:00:00Z' }]));
  await ir(page, 'cobros');
  await page.locator('[data-decisiones="/cobros"]').click();
  await expect(page.getByRole('dialog', { name: 'Por decidir' })).toContainText('1 penalización pendiente de aprobar');
});
