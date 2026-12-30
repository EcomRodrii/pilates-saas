import { test, expect, type Locator, type Route } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';
import { montar, ir } from './panel-sembrado';
import { DEFAULT_THEME } from '../lib/theme-schema';
import { fixtureSociaLista } from './socia-lista';
import { tokenDeSesion } from './enlace-de-correo';
import { resolveBloquesPantalla } from '../lib/portal-home-bloques';

// Capturas de la app completa con el tema PUBLICADO que pinta el servidor (el `<style>` del layout, como en
// producción): Crema de serie y Carbón (slug `tentare-carbon`, lib/studio-seo.ts). En Carbón además se mide el
// contraste de textos, iconos y controles activos. Solo corre con CAPTURAS=<carpeta> (job `e2e-capa-defecto`
// del CI, que las sube como artefacto). Datos inventados.

test.skip(!process.env.CAPTURAS, 'Solo para generar capturas (CAPTURAS=<carpeta>)');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 180_000 });

// `heredado` = un estudio con Carbón + Editorial elegidos que publicó ANTES del corte: su app se ve como hoy (ANTES);
// `carbon` = el mismo tema ya publicado desde el corte (DESPUÉS).
const TEMAS = [
  { id: 'crema', slug: SLUG, estilo: 'crema', archivo: 'crema' },
  { id: 'heredado', slug: 'tentare-heredado', estilo: 'carbon', archivo: 'antes-heredado' },
  { id: 'carbon', slug: 'tentare-carbon', estilo: 'carbon', archivo: 'despues-carbon' },
] as const;
const PANTALLAS = [['inicio', ''], ['reserva', '/reservar'], ['mi-cuenta', '/perfil']] as const;

/** Lo que tiene que leerse en cada pantalla y su contraste mínimo (4,5 texto; 3 iconos y días apagados). */
const LEGIBLE: Record<string, [string, number][]> = {
  inicio: [
    ['.pestanas-estudio a span', 4.5], ['.pestanas-estudio a svg', 3], ['.tarjeta-vacia p', 4.5],
    ['.tarjeta-vacia > span:not(.tarjeta-vacia__icono)', 4.5], ['.cabecera-estudio__arriba .boton-redondo svg', 3],
  ],
  reserva: [['.pestanas-estudio a span', 4.5], ['.day__semana', 3], ['.day__numero', 3]],
  'mi-cuenta': [['.ficha-cuenta__ver', 4.5]],
};

/** Contraste del color de cada elemento contra lo que tiene detrás, componiendo fondos y opacidades en un lienzo. */
const contrastes = (l: Locator) => l.evaluateAll((els) => els.map((el) => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const pinta = (color: string, alfa = 1) => { ctx.globalAlpha = alfa; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); };
  const lee = () => {
    const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const cadena: Element[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) cadena.unshift(n);
  pinta('#ffffff');
  let opacidad = 1;
  for (const n of cadena) {
    const cs = getComputedStyle(n);
    opacidad *= Number(cs.opacity);
    pinta(cs.backgroundColor, opacidad);
  }
  const fondo = lee();
  pinta(getComputedStyle(el).color, opacidad);
  const tinta = lee();
  return (Math.max(fondo, tinta) + 0.05) / (Math.min(fondo, tinta) + 0.05);
}));

for (const tema of TEMAS) {
  for (const [nombre, ruta] of PANTALLAS) {
    test(`${tema.id} · ${nombre}`, async ({ page }) => {
      await sembrarSociaCompleta(page, { relojMadrid: true });
      await page.goto(`/portal/${tema.slug}${ruta}`);
      const app = page.locator(".student-app[data-capa='nueva']").first();
      await expect(app).toBeVisible({ timeout: 90_000 });
      await expect(app).toHaveAttribute('data-estilo', tema.estilo);
      await expect(page.locator('main')).toBeVisible({ timeout: 60_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.clock.runFor(3000);
      await page.screenshot({ path: `${process.env.CAPTURAS}/${tema.archivo}-${nombre}.png`, fullPage: true });

      if (tema.id !== 'carbon') return;
      const flojos: string[] = [];
      for (const [selector, minimo] of LEGIBLE[nombre]) {
        const vistos = await contrastes(app.locator(selector));
        if (!vistos.length) flojos.push(`${selector}: no está en la pantalla`);
        else if (Math.min(...vistos) < minimo) flojos.push(`${selector}: ${Math.min(...vistos).toFixed(2)} < ${minimo}`);
      }
      expect(flojos).toEqual([]);
    });
  }
}

// La marca que sale del SERVIDOR, sin que el editor ponga nada: app, entrada y página de reservas de un estudio con
// color, banner y portada propios (`tentare-marca`, lib/studio-seo.ts), también después de recargar.
const MARCA_RGB = 'rgb(138, 59, 94)';

test('marca desde el servidor: app con banner, entrada con portada y reservas', async ({ page }) => {
  const foto = (nombre: string) => page.screenshot({ path: `${process.env.CAPTURAS}/servidor-${nombre}.png` });
  await page.goto('/portal/tentare-marca/acceso/login');
  await expect(page.locator(".student-app[data-capa='nueva']").first()).toHaveAttribute('data-estilo', 'rubor', { timeout: 90_000 });
  await expect(page.locator('img[src*="hero-video-poster"]').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1_500);
  await foto('1-entrada');

  await page.goto('/reservar/tentare-marca');
  await page.locator('#horario').waitFor({ timeout: 90_000 });
  const marca = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--portal-brand-estudio').trim());
  expect(marca.toUpperCase()).toBe('#8A3B5E');
  // Y la que de verdad pinta la página.
  const pintada = await page.evaluate(() => getComputedStyle(document.querySelector('#horario')!).getPropertyValue('--portal-brand').trim());
  expect(pintada.toUpperCase()).toBe('#8A3B5E');
  await page.waitForTimeout(1_500);
  await foto('2-reservas');

  await sembrarSociaCompleta(page, { relojMadrid: true });
  await page.goto('/portal/tentare-marca');
  const banner = page.getByTestId('banner-inicio');
  for (const vuelta of ['3-inicio', '4-inicio-recargado']) {
    await expect(banner).toContainText('Semana de puertas abiertas', { timeout: 90_000 });
    await expect(banner.getByRole('link', { name: 'Ver clases' })).toHaveCSS('background-color', MARCA_RGB);
    await page.clock.runFor(3000);
    await foto(vuelta);
    if (vuelta === '3-inicio') await page.reload();
  }
});

// El editor de verdad (el panel compilado, con la app real en la vista previa) en sus tres modos, con el panel en claro
// y en oscuro, sobre un estudio con color y tipografía propios. De paso comprueba que abrirlo no marca cambios y que
// añadir un banner publica solo el banner.
const TEMA_PROPIO = {
  ...DEFAULT_THEME, primary: '#8A3B5E', appAlumnaServidor: 1 as const,
  appAlumna: { estilo: 'rubor', tipografia: 'serena', marca: 'fiel', boton: 'marca', encuadre: 'arriba' },
  reservarTitular: 'Reserva tu clase',
};
const json = (r: Route, cuerpo: unknown) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(cuerpo) });

test.describe('editor', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const modo of ['claro', 'oscuro'] as const) {
    test(`editor en tres modos · ${modo}`, async ({ page }) => {
      const envios: { campos: Record<string, unknown> }[] = [];
      await montar(page);
      await page.addInitScript((oscuro) => localStorage.setItem('panel-dark-mode', oscuro), modo === 'oscuro' ? '1' : '0');
      await page.route('**/rest/v1/studios**', (r) => json(r, {
        id: 'studio-test', nombre: 'Pilates Centro', slug: 'pilates-centro', owner_auth_user_id: 'auth-e2e-duena',
        plan: 'ESTUDIO', subscription_status: 'active', moneda: 'EUR', iva_por_defecto: 21,
      }));
      await page.route('**/api/estudio/interruptores**', (r) => json(r, { panelNuevo: true, shellNuevo: true, editorWeb: true }));
      await page.route((u) => u.pathname === '/api/theme', (r) => json(r, TEMA_PROPIO));
      await page.route((u) => u.pathname === '/api/theme/publish', (r) => {
        const cuerpo = r.request().postDataJSON() as { campos: Record<string, unknown> };
        envios.push(cuerpo);
        return json(r, { ...TEMA_PROPIO, ...cuerpo.campos });
      });
      const bloques = resolveBloquesPantalla(null, 'reservar').publicado;
      await page.route('**/api/portal-bloques**', (r) => json(r, bloques));
      // Lo que pide la página de reservas de dentro del marco; sin esto la captura sale con el error de carga.
      await page.route('**/api/public/studio-data', (r) => json(r, {
        studio: { id: 'studio-test', nombre: 'Pilates Centro', slug: 'tentare', ciudad: 'Marbella', descripcion: 'Estudio pequeño.', colorPrimario: '#8A3B5E' },
        tiposClase: [], salas: [], instructores: [], spots: [], planesTarifa: [], sesiones: [], videosOnDemand: [],
        rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [], challengeDefinitions: [],
        citasServicios: [], citasDisponibilidad: [], aforoReservas: [], socia: null,
        bloquesReservar: bloques, reservarTitular: 'Reserva tu clase',
      }));
      await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));

      const foto = (nombre: string) => page.screenshot({ path: `${process.env.CAPTURAS}/editor-${modo}-${nombre}.png` });
      // La foto se hace con el panel de la sección ya puesto, no en el instante del clic.
      const seccion = async (nombre: string) => {
        const boton = page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: nombre, exact: true });
        await boton.click();
        await expect(boton).toHaveAttribute('aria-current', 'page');
        await page.waitForTimeout(800);
      };
      const editor = page.locator('[data-testid="editor-web"]:not([aria-hidden="true"])');
      const guardar = editor.getByRole('button', { name: 'Guardar', exact: true });
      const marco = page.frameLocator('iframe[title="Vista previa de la app de tus clientes"]');

      await ir(page, 'configuracion/editor-web?pagina=app');
      await expect(marco.locator('.student-app').first()).toBeVisible({ timeout: 90_000 });
      await page.waitForTimeout(3_000);
      // Abrirlo no cambia nada de lo que el estudio ya tenía.
      await expect(guardar).toBeDisabled();
      await foto('1-app-estilo');
      await seccion('Colores');
      await foto('2-app-colores');
      await seccion('Tipografía');
      await foto('3-app-tipografia');
      await seccion('Banner');
      await page.getByRole('button', { name: 'Añadir banner' }).click();
      await page.getByLabel('Título del banner').fill('Semana de puertas abiertas');
      await page.getByLabel('Texto', { exact: true }).fill('Ven a probar una clase con nosotras.');
      await expect(marco.getByTestId('banner-inicio')).toContainText('Semana de puertas abiertas');
      await page.waitForTimeout(1_000);
      await foto('4-app-banner-borrador');
      await guardar.click();
      await expect.poll(() => envios.length).toBe(1);
      expect(Object.keys(envios[0].campos)).toEqual(['appBanner']);
      await expect(guardar).toBeDisabled();
      // Al guardar se vuelve a montar la vista previa: se espera a que la app vuelva a pintar el banner.
      await expect(marco.getByTestId('banner-inicio')).toContainText('Semana de puertas abiertas', { timeout: 60_000 });
      await page.waitForTimeout(1_000);
      await foto('5-app-banner-publicado');

      const selector = editor.getByRole('combobox', { name: 'Página que editas' });
      await selector.selectOption('widgets');
      await expect(editor.locator('#widgets')).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(3_000);
      await foto('6-widgets');
      await selector.selectOption('reservas');
      await expect(page.frameLocator('iframe[title="Vista previa de la página de reservas"]').locator('h1')).toHaveText('Reserva tu clase', { timeout: 60_000 });
      await page.waitForTimeout(2_000);
      await foto('7-pagina-de-reservas');
      await selector.selectOption('app');
      await seccion('Banner');
      await expect(page.getByLabel('Título del banner')).toHaveValue('Semana de puertas abiertas');
      expect(envios.length).toBe(1);

      await seccion('Entrada');
      await expect(marco.locator('.st-entrada-tarjeta')).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(1_500);
      await foto('8-entrada-tus-datos');
      await seccion('Contenido del inicio');
      await page.waitForTimeout(2_000);
      await foto('9-contenido-del-inicio');
      await seccion('Colores');
      const detalles = page.getByRole('radiogroup', { name: 'Color de los detalles' }).or(page.getByRole('group', { name: 'Color de los detalles' }));
      await detalles.getByText('Otro').click();
      await page.getByRole('textbox', { name: 'Color de los detalles de tu app en hexadecimal' }).fill('#FFDBE5');
      await page.getByRole('textbox', { name: 'Color de los detalles de tu app en hexadecimal' }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(1_500);
      await foto('10-detalles-rosa-claro');
    });
  }
});

// Evidencia de la entrada (correo, código y «Tus datos»), con y sin logo del estudio. Datos inventados.
const ENTRADAS = [['sinlogo', SLUG], ['logo', 'tentare-logo']] as const;
for (const [nombre, slug] of ENTRADAS) {
  test(`entrada · ${nombre}`, async ({ page }) => {
    const ok = (r: Route, cuerpo: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(cuerpo) });
    await page.route('**/rest/v1/**', (r) => ok(r, { id: 'studio-test' }));
    await page.route('**/api/public/studio-data', (r) => ok(r, fixtureSociaLista()));
    await page.route((u) => u.pathname === '/api/public/session', (r) => ok(r, { error: 'sin ficha' }, 404));
    await page.route('**/auth/v1/otp*', (r) => ok(r, {}));
    await page.route('**/auth/v1/user*', (r) => ok(r, { id: 'auth-nueva', email: 'nueva@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-24T10:00:00Z' }));
    await page.route('**/api/auth/otp/verificar', (r) => ok(r, { ok: true, session: { access_token: tokenDeSesion('auth-nueva'), refresh_token: 'e2e-refresh' } }));
    const foto = async (paso: string) => { await page.waitForTimeout(1_500); await page.screenshot({ path: `${process.env.CAPTURAS}/entrada-${nombre}-${paso}.png`, fullPage: true }); };

    await page.goto(`/portal/${slug}/acceso/login?next=${encodeURIComponent(`/portal/${slug}/perfil`)}`);
    const codigo = page.getByTestId('codigo-correo');
    await expect(page.getByLabel('Tu correo')).toBeVisible({ timeout: 90_000 });
    await foto('1-correo');
    await expect(async () => {
      await page.getByLabel('Tu correo').fill('nueva@example.com');
      await page.getByRole('button', { name: 'Seguir', exact: true }).click();
      await expect(codigo).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await foto('2-codigo');
    await codigo.fill('482913');
    await expect(page.getByLabel('Nombre')).toBeVisible({ timeout: 60_000 });
    await foto('3-datos');
  });
}
