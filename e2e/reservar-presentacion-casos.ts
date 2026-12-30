import { test, expect, type Page } from '@playwright/test';

// La presentación que un estudio elige para su página de reservas (Configuración › Mi web): el logo a lo ancho
// en la cabecera, la foto de cada actividad a lo ancho, la descripción solo al elegir la clase, sin instructores y con
// la actividad en un desplegable. Apagado, la
// página se ve como siempre. Estudio y datos inventados.
//
// Se registran desde dos ficheros porque hay dos tarjetas de clase: la de `reservar-presentacion.spec.ts` (suite
// general, capa nueva apagada) y la del job «capa nueva por defecto», que es la que se ve en producción.

const S = 'studio-test';
const ALMACEN = 'https://almacen.invalid/storage/v1/object/public/avatars';
const LOGO = `${ALMACEN}/logo-e2e.svg`;
const FOTO = `${ALMACEN}/clase-e2e.svg`;
const CATALOGO = '/por-defecto/clase-yoga.webp';
const DESCRIPCION = 'Máquina, muelles y control: grupos pequeños para corregirte.';

const svg = (w: number, h: number, texto: string, fondo: string, tinta: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${fondo}"/>` +
  `<text x="50%" y="50%" fill="${tinta}" font-family="sans-serif" font-weight="700" font-size="${Math.round(h * 0.3)}" text-anchor="middle" dominant-baseline="central">${texto}</text></svg>`;

const sesion = (id: string, tipo: string, hora: string) => ({
  id, studioId: S, tipoClaseId: tipo, salaId: 'sala-1', instructorId: 'ins-1',
  inicio: `2026-08-12T${hora}:00:00+02:00`, fin: `2026-08-12T${hora}:50:00+02:00`, aforoMaximo: 10, cancelada: false,
});

const datos = (slug: string, presentacion: Record<string, boolean>) => ({
  studio: {
    id: S, nombre: 'Estudio Alma', slug, ciudad: 'Marbella', direccion: 'Calle Larios 1', email: 'hola@example.com',
    telefono: '+34 600 111 222', cancelacionVentanaHoras: 12, colorPrimario: '#2C352C', logoUrl: LOGO,
  },
  tiposClase: [
    { id: 'tc-r', studioId: S, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null, fotoUrl: FOTO, descripcion: DESCRIPCION },
    { id: 'tc-m', studioId: S, nombre: 'Mat', color: '#5B6B7A', nivel: 'TODOS', ventanaCancelacionHoras: null },
    // La de catálogo GUARDADA en el tipo (así están casi todos los estudios) y una propia que ya no carga.
    { id: 'tc-c', studioId: S, nombre: 'Yoga', color: '#5B7A6B', nivel: 'TODOS', ventanaCancelacionHoras: null, fotoUrl: CATALOGO },
    { id: 'tc-x', studioId: S, nombre: 'Barre', color: '#7A5B6B', nivel: 'TODOS', ventanaCancelacionHoras: null, fotoUrl: `${ALMACEN}/rota-e2e.svg` },
  ],
  salas: [{ id: 'sala-1', studioId: S, nombre: 'Sala 1', capacidad: 10 }],
  instructores: [{ id: 'ins-1', studioId: S, nombre: 'Ana', rol: 'INSTRUCTOR' }],
  spots: [], planesTarifa: [], sesiones: [sesion('s1', 'tc-r', '10'), sesion('s2', 'tc-m', '18'), sesion('s3', 'tc-c', '19'), sesion('s4', 'tc-x', '20')],
  videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [],
  challengeDefinitions: [], citasServicios: [], citasDisponibilidad: [], aforoReservas: [], socia: null,
  ...presentacion,
});

const TODO = { reservarLogoHorizontal: true, reservarFotoAncha: true, reservarSinDescripcion: true };
const SOBRIA = { reservarSinInstructor: true, reservarFiltroDesplegable: true };
const MOVIL = { width: 390, height: 844 };
const TABLET = { width: 768, height: 1024 };
const ESCRITORIO = { width: 1280, height: 800 };

async function abrir(page: Page, slug: string, opts: { tamano: { width: number; height: number }; presentacion?: Record<string, boolean>; q?: string; logoRoto?: boolean; enFicha?: boolean }) {
  await page.setViewportSize(opts.tamano);
  await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await page.route('**/rest/v1/**', (r) => r.fulfill(json({ id: S })));
  await page.route('**/api/theme**', (r) => r.fulfill(json({ primary: '#2C352C', radius: 12 })));
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(datos(slug, opts.presentacion ?? {}))));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'no' }, 404)));
  await page.route('**/storage/v1/**', (r) => {
    const url = r.request().url();
    if (url.includes('rota-e2e') || (url.includes('logo-e2e') && opts.logoRoto)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({
      status: 200, contentType: 'image/svg+xml',
      body: url.includes('logo-e2e') ? svg(400, 100, 'ESTUDIO ALMA', '#FFFFFF', '#2C352C') : svg(1600, 900, 'REFORMER', '#7C6A52', '#FFFFFF'),
    });
  });
  await page.goto(`/reservar/${slug}?tab=clases${opts.q ?? ''}`);
  // El enlace directo a una clase desmonta la lista: se espera a su ficha.
  const listo = opts.enFicha ? page.getByText('TE HAN INVITADO A ESTA CLASE') : page.locator('.reserva-slot-row').first();
  await listo.waitFor({ timeout: 150_000 });
  await page.waitForTimeout(900);
}

const fila = (page: Page, nombre: string) => page.locator('.reserva-slot-row').filter({ hasText: nombre });
const marca = (page: Page) => page.locator('header [data-marca-estudio]');
const captura = (page: Page, nombre: string) =>
  page.screenshot({ path: `${process.env.E2E_CAPA_DEFECTO === '1' ? 'capturas-kit' : 'test-results'}/presentacion-${nombre}.png` });

export function pruebasDePresentacion() {
  // La capa nueva (producción) lleva sus propios filtros: desplegables bajo los días, y «Reservar ahora».
  const NUEVA = process.env.E2E_CAPA_DEFECTO === '1';
  test.describe('Presentación de la página de reservas', () => {
    test.use({ timezoneId: 'Europe/Madrid', serviceWorkers: 'block' });
    test.describe.configure({ timeout: 180_000 });

    test('sin elegir nada, como siempre: inicial y nombre, miniatura', async ({ page }) => {
      await abrir(page, 'tentare', { tamano: MOVIL });
      if (process.env.E2E_CAPA_DEFECTO === '1') {
        // Capa nueva: el listado no repite logo y nombre; el nombre queda para el lector de pantalla.
        await expect(marca(page)).toHaveCount(0);
        await expect(page.getByRole('banner')).toContainText('Estudio Alma');
        // Sin portada, la página sigue teniendo su encabezado (oculto mientras el estudio no escriba uno).
        await expect(page.getByRole('heading', { level: 1, name: 'Encuentra tu próxima clase' })).toHaveCount(1);
      } else {
        await expect(marca(page)).toHaveAttribute('data-marca-estudio', 'inicial');
        await expect(page.getByRole('banner').getByText('Estudio Alma', { exact: true })).toBeVisible();
      }
      const foto = (await fila(page, 'Reformer').locator('img').first().boundingBox())!;
      expect(foto.width).toBeLessThanOrEqual(110);
      await expect(fila(page, 'Reformer')).toContainText('Ana');
      await expect(page.getByRole('group', { name: 'Filtrar por tipo de clase' })).toHaveCount(NUEVA ? 0 : 1);
      await expect(page.getByRole('combobox', { name: 'Filtrar por actividad' })).toHaveCount(NUEVA ? 1 : 0);
      await captura(page, 'antes-movil');
    });

    for (const [nombre, tamano] of [['movil', MOVIL], ['escritorio', ESCRITORIO]] as const) {
      test(`${nombre}: logo a lo ancho sin repetir el nombre, foto entera y descripción al elegir`, async ({ page }) => {
        await abrir(page, 'tentare', { tamano, presentacion: TODO });

        await expect(marca(page)).toHaveAttribute('data-marca-estudio', 'horizontal');
        const logo = (await marca(page).boundingBox())!;
        expect(logo.width).toBeGreaterThan(100);
        expect(logo.width).toBeLessThanOrEqual(180);
        // El nombre sigue para el lector de pantalla, pero no se pinta al lado del logo.
        const texto = (await page.getByRole('banner').getByText('Estudio Alma', { exact: true }).boundingBox())!;
        expect(texto.width).toBeLessThanOrEqual(1);
        const acceder = (await page.getByRole('banner').getByRole('button', { name: 'Acceder' }).boundingBox())!;
        expect(acceder.x).toBeGreaterThanOrEqual(logo.x + logo.width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(tamano.width);

        const banner = fila(page, 'Reformer').locator('img[src*="clase-e2e"]');
        const caja = (await banner.boundingBox())!;
        expect(caja.width).toBeGreaterThanOrEqual(218);
        expect(caja.width / caja.height).toBeCloseTo(16 / 9, 1);
        // Sin foto propia no se amplía la de catálogo: ni ausente, ni guardada en el tipo, ni con la propia rota.
        for (const actividad of ['Mat', 'Yoga', 'Barre']) {
          const foto = fila(page, actividad).locator('img').first();
          await foto.scrollIntoViewIfNeeded();
          await expect(foto).toHaveAttribute('src', /\/por-defecto\//);
          await expect.poll(() => foto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
          expect((await foto.boundingBox())!.width).toBeLessThanOrEqual(110);
        }
        await page.evaluate(() => window.scrollTo(0, 0));

        await expect(page.getByText(DESCRIPCION)).toHaveCount(0);
        await captura(page, `despues-${nombre}`);
        await fila(page, 'Reformer').click();
        await expect(page.getByText(DESCRIPCION)).toBeVisible();
        await captura(page, `elegida-${nombre}`);
      });
    }

    for (const [nombre, tamano, q] of [['movil', MOVIL, ''], ['tablet', TABLET, ''], ['escritorio', ESCRITORIO, ''], ['incrustada', MOVIL, '&embed=1']] as const) {
      test(`${nombre}: sin instructores y con la actividad en un desplegable, todas las clases del día por hora`, async ({ page }) => {
        await abrir(page, 'tentare', { tamano, presentacion: SOBRIA, q });
        const filas = page.locator('.reserva-slot-row');
        await expect(filas).toContainText(['Reformer', 'Mat', 'Yoga', 'Barre']);
        await expect(fila(page, 'Reformer')).toContainText('Todos los niveles');
        await expect(fila(page, 'Reformer')).toContainText('50 min');
        await expect(fila(page, 'Reformer').getByText(NUEVA ? 'Reservar ahora' : 'Reservar', { exact: true })).toBeVisible();
        await expect(page.getByText(/\bAna\b/)).toHaveCount(0);
        await expect(page.getByRole('group', { name: 'Filtrar por instructor' })).toHaveCount(0);
        await expect(page.getByRole('group', { name: 'Filtrar por tipo de clase' })).toHaveCount(0);

        const actividad = page.getByRole('combobox', { name: 'Filtrar por actividad' });
        await actividad.selectOption({ label: 'Mat' });
        await expect(filas).toHaveCount(1);
        await actividad.selectOption({ label: NUEVA ? 'Actividades' : 'Todas las actividades' });
        await expect(filas).toHaveCount(4);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(tamano.width);
        await captura(page, `sobria-${nombre}`);
        await fila(page, 'Reformer').click();
        // Se espera a la pantalla siguiente (la lista se quita) antes de buscar el nombre en ella.
        await expect(fila(page, 'Mat')).toBeHidden();
        await expect(page.getByRole('heading', { name: 'Entra para reservar' })).toBeVisible();
        await expect(page.getByText(/\bAna\b/)).toHaveCount(0);
      });
    }

    test('logo que no carga: vuelven la inicial y el nombre', async ({ page }) => {
      await abrir(page, 'tentare', { tamano: MOVIL, presentacion: TODO, logoRoto: true });
      await expect(marca(page)).toHaveAttribute('data-marca-estudio', 'inicial');
      await expect(page.getByRole('banner').getByText('Estudio Alma', { exact: true })).toBeVisible();
    });

    test('enlace directo a una clase: la descripción quitada de la lista se ve en su ficha', async ({ page }) => {
      await abrir(page, 'tentare', { tamano: MOVIL, presentacion: TODO, q: '&sesion=s1', enFicha: true });
      await expect(page.getByText(DESCRIPCION)).toBeVisible();
    });

    test('incrustada en su web (embed=1): la lista igual, y sin cabecera', async ({ page }) => {
      await abrir(page, 'tentare', { tamano: MOVIL, presentacion: TODO, q: '&embed=1' });
      await expect(page.getByRole('banner')).toHaveCount(0);
      const caja = (await fila(page, 'Reformer').locator('img[src*="clase-e2e"]').boundingBox())!;
      expect(caja.width).toBeGreaterThan(250);
      await expect(page.getByText(DESCRIPCION)).toHaveCount(0);
    });
  });
}
