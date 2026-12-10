import { test, expect, type Page } from '@playwright/test';
import { SLUG, SOCIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// «On Demand» en la app de la alumna: lo que el servidor reparte se pinta tal cual (sin candados ni tienda), un vídeo se ve
// en el reproductor, marcar «vista» se confirma con el servidor, y el directo solo lleva «Entrar» si el servidor mandó la entrada.

const base = `/portal/${SLUG}`;
const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const video = (id: string, titulo: string, extra: Record<string, unknown> = {}) => ({
  id, titulo, descripcion: null, youtubeId: 'dQw4w9WgXcQ', duracionMinutos: 12, nivel: 'Principiante', material: null, zonas: [], segundos: 0, visto: false, favorito: false, ...extra,
});
const CATALOGO = {
  activo: true,
  colecciones: [
    { id: 'c-1', tipo: 'COLECCION', titulo: 'Espalda sana', descripcion: null, portadaUrl: null, destacada: false, videos: [video('v-1', 'Cuello suelto', { segundos: 300 }), video('v-2', 'Hombros abiertos')] },
    { id: 'c-2', tipo: 'PROGRAMA', titulo: 'Programa 4 semanas', descripcion: 'Un mes de práctica.', portadaUrl: null, destacada: false, videos: [video('v-3', 'Semana 1', { visto: true }), video('v-4', 'Semana 2')] },
  ],
  seguirViendo: [{ coleccionId: 'c-1', video: video('v-1', 'Cuello suelto', { segundos: 300 }) }],
  directos: [
    { sesionId: 's-1', titulo: 'Reformer', inicio: '2026-12-09T10:05:00Z', fin: '2026-12-09T11:00:00Z', estado: 'abierto', reservada: true, entrada: { proveedor: 'meet', url: 'https://meet.google.com/abc-defg-hij' } },
    { sesionId: 's-2', titulo: 'Mat', inicio: '2026-12-10T10:00:00Z', fin: '2026-12-10T11:00:00Z', estado: 'pronto', reservada: false, entrada: null },
  ],
};

export async function montar(page: Page, progresoStatus = 200) {
  // El diseño nuevo de la app (el que ven los clientes): cabecera del estudio con las secciones arriba, sin barra abajo.
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  (f.studio as Record<string, unknown>).ondemandActivo = true;
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' })));
  await page.route(/youtube\.com|ytimg\.com/, (r) => r.abort());
  const intentos = { catalogo: 0, progreso: [] as Array<Record<string, unknown>> };
  await page.route((u) => u.pathname === '/api/public/ondemand', (r) => { intentos.catalogo++; return r.fulfill(json(CATALOGO)); });
  await page.route((u) => u.pathname === '/api/public/ondemand/progreso', (r) => {
    intentos.progreso.push(r.request().postDataJSON() ?? {});
    return r.fulfill(progresoStatus === 200 ? json({ ok: true }) : json({ error: 'no' }, progresoStatus));
  });
  return intentos;
}

test.describe('App del cliente · On Demand', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

  test('lista lo que el servidor reparte, sin tienda ni candados; el directo solo entra con entrada', async ({ page }) => {
    const intentos = await montar(page);
    await page.goto(`${base}/ondemand`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Seguir viendo' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'Espalda sana' })).toBeVisible();
    expect(intentos.catalogo).toBeGreaterThan(0);
    await expect(page.getByText(/comprar|desbloquear|suscríbete/i)).toHaveCount(0);

    await page.getByRole('tab', { name: 'Programas' }).click();
    await expect(page.getByText('Programa 4 semanas')).toBeVisible();
    await expect(page.getByText('1 de 2 clases')).toBeVisible();

    await page.getByRole('tab', { name: 'Directos' }).click();
    const entrar = page.getByRole('link', { name: 'Entrar a la clase' });
    await expect(entrar).toHaveCount(1);
    await expect(entrar).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
    await expect(entrar).toHaveAttribute('rel', /noopener/);
    await expect(page.getByText('Reserva tu plaza en Clases para entrar.')).toBeVisible();
  });

  test('un vídeo se ve y «Marcar como vista» se guarda con el servidor', async ({ page }) => {
    const intentos = await montar(page);
    await page.goto(`${base}/ondemand/video/v-1?c=c-1`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Cuello suelto' }).last()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'A continuación' })).toBeVisible();
    await page.getByRole('button', { name: 'Marcar como vista' }).click();
    await expect(page.getByRole('button', { name: 'Vista' })).toBeVisible();
    expect(intentos.progreso).toContainEqual({ slug: SLUG, videoId: 'v-1', visto: true });
  });

  test('si el servidor dice que no, no se dice que está vista (con contador de intentos)', async ({ page }) => {
    const intentos = await montar(page, 503);
    await page.goto(`${base}/ondemand/video/v-1?c=c-1`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Marcar como vista' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Marcar como vista' }).click();
    await expect(page.getByText('No se ha podido guardar. Prueba otra vez.')).toBeVisible();
    expect(intentos.progreso.length).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Vista', exact: true })).toHaveCount(0);
  });
});
