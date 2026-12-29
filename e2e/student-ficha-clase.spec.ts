import { test, expect, type Page } from '@playwright/test';
import { SLUG, SESION_ID, SOCIO_ID, sembrarSociaCompleta, type OpcionesSocia } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';

test.beforeEach(({ page }) => encenderDisenoNuevo(page));

// La ficha de una clase (P10 + P02, 5-oct-2026): la foto entera y el título DEBAJO, «Cómo vienes» con sus datos, las
// filas con icono, «Cómo llegar» y «Escribe al estudio». Todo afirmado dentro de su testid o `data-fila`. Desde el
// rediseño «Clase fija y bonos, ordenados» (6-oct-2026) lo que dice «Cómo vienes» NO se repite en la fila corta.
//
// Horas con zona explícita (+02:00) y el reloj en hora de Madrid: el test dice lo mismo con TZ=UTC (el CI).

const base = `/portal/${SLUG}`;
const MOVIL = { width: 390, height: 844 };

/** La clase del fixture: 10:00–10:50 de Madrid del 12-ago-2026, con su zona. */
function conZona(f: Record<string, unknown>) {
  const [s] = f.sesiones as Record<string, unknown>[];
  s.inicio = '2026-08-12T10:00:00+02:00';
  s.fin = '2026-08-12T10:50:00+02:00';
}

async function abrir(page: Page, o: OpcionesSocia = {}) {
  const a = await sembrarSociaCompleta(page, { relojMadrid: true, ...o, ajustar: (f) => { conZona(f); o.ajustar?.(f); } });
  await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Reformer' })).toBeVisible({ timeout: 45_000 });
  return a;
}

/**
 * La lista CERRADA de lo que puede pedir la ficha (medida en esta rama): el payload, la sesión, la campana, el interruptor
 * «Clase fija» y el aforo ligero (este depende del reloj: no se pide si el payload tiene menos de 5 s). «Cómo vienes»,
 * compartir y las filas salen del payload en caché: una petición nueva tiene que venir con su motivo y cambiar esta lista.
 * La cobertura se pide cuando la tarjeta iba a afirmar que algo suyo cubre la clase: eso solo lo sabe el servidor.
 */
const RUTAS_DE_LA_FICHA = new Set([
  '/api/notifications', '/api/public/aforo', '/api/public/clases-fijas', '/api/public/session', '/api/public/studio-data',
  '/api/public/cobertura-reserva',
  // «Quién va» y el latido de amigas (dic-2026).
  '/api/public/social/amigas', '/api/public/social/clase/ses-10',
]);

test.describe('Student PWA · ficha de una clase', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: MOVIL });

  test('con bono: la foto sola arriba, el título debajo, «Cómo vienes» con su saldo y las cinco filas', async ({ page }) => {
    const a = await abrir(page, { reglasCreditos: [{ trigger: 'ASISTENCIA_CLASE', creditos: 10 }] });
    const heroe = await page.getByTestId('ficha-heroe').boundingBox();
    const titulo = await page.getByRole('heading', { level: 1 }).boundingBox();
    // La hoja de contenido sube 24 px sobre la foto (maqueta de oct-2026), pero el título va DENTRO de ella, no sobre la foto.
    expect(heroe!.y + heroe!.height - 24, 'el título tiene que ir DEBAJO de la foto').toBeLessThanOrEqual(titulo!.y + 1);

    const cv = page.getByTestId('como-vienes');
    await expect(cv).toContainText('Bono 8 sesiones');
    await expect(cv).toContainText('Te quedan 5');
    // En la primera pantalla, sin hacer scroll.
    const caja = await cv.boundingBox();
    expect(caja!.y, '«Cómo vienes» empieza fuera de la primera pantalla').toBeLessThan(MOVIL.height);
    await expect(cv.getByRole('link', { name: /Ver/ })).toHaveAttribute('href', `${base}/bonos/sus-1`);
    // El bono se nombra en su tarjeta, no también en la fila corta de arriba.
    await expect(page.getByTestId('pago-corto')).toHaveCount(0);

    await expect(page.locator('[data-fila="cuando"]')).toHaveText('12 de ago de 2026 10:00 — 10:50');
    await expect(page.locator('[data-fila="duracion"]')).toHaveText('Duración: 50 min');
    await expect(page.locator('[data-fila="donde"]')).toContainText('Sala 1 · Tentare');
    await expect(page.locator('[data-fila="plazas"]')).toHaveText('Quedan 10 plazas de 10');
    await expect(page.locator('[data-fila="cancelacion"]')).toBeVisible();
    await expect(page.locator('[data-fila="creditos"]')).toHaveText('+10 créditos al asistir');

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(MOVIL.width);
    expect(a.sinMockear()).toEqual([]);
    const pedidas = Object.keys(a.llamadas());
    expect(pedidas, 'la ficha no ha pedido ni su payload: el test no prueba nada').toContain('/api/public/studio-data');
    expect(pedidas.filter((r) => !RUTAS_DE_LA_FICHA.has(r)), 'la ficha pide algo que no pedía').toEqual([]);
  });

  test('la portada del estudio no se le pone a una clase sin foto propia', async ({ page }) => {
    await abrir(page, { ajustar: (f) => { (f.studio as Record<string, unknown>).imagenBienvenidaUrl = '/banner-del-estudio.webp'; } });
    const foto = page.getByTestId('ficha-heroe').locator('img');
    await expect(foto).toHaveAttribute('src', /por-defecto/);
    expect(await foto.getAttribute('src')).not.toContain('banner-del-estudio');
  });

  test('una sola fila de controles sobre la foto: volver, favorita y compartir, sin la barra del estudio', async ({ page }) => {
    // Decisión del fundador (6-oct-2026): antes eran dos filas de botones flotando sobre la misma foto (estudio,
    // campana y avatar; debajo, volver, favorita y compartir). El diseño nuevo no tiene barra abajo: se sale con «Volver».
    await abrir(page);
    const heroe = (await page.getByTestId('ficha-heroe').boundingBox())!;
    await expect(page.locator('header[data-vt-ancla="cabecera"]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Notificaciones/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Tu perfil/ })).toHaveCount(0);

    const controles = [
      page.getByRole('button', { name: 'Volver' }),
      page.getByRole('button', { name: /favorita/ }),
      page.getByRole('button', { name: /esta clase/ }),
    ];
    const ys: number[] = [];
    for (const c of controles) {
      await expect(c).toBeVisible();
      const b = (await c.boundingBox())!;
      // Arriba de la foto, no a media altura.
      expect(b.y - heroe.y, 'el control flota demasiado abajo').toBeLessThan(60);
      ys.push(Math.round(b.y + b.height / 2));
    }
    expect(Math.max(...ys) - Math.min(...ys), 'los tres controles van en UNA fila').toBeLessThanOrEqual(2);

    await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0);
  });

  test('cuota con tope: «Incluida en tu cuota» y su tope, sin contador de sesiones', async ({ page }) => {
    await abrir(page, { bono: null, cuota: { limiteSemanal: 2 } });
    const cv = page.getByTestId('como-vienes');
    await expect(cv).toContainText('Incluida en tu cuota');
    await expect(cv).toContainText('hasta 2 clases a la semana');
    await expect(cv).not.toContainText(/Te quedan|sesi/);
  });

  test('en lista de espera con la cuota agotada: lo dice, y salir de la lista no «pierde» ninguna sesión', async ({ page }) => {
    const aviso = 'Tu cuota no tiene clases disponibles para esta: si se libera una plaza, no se te asignará.';
    await sembrarSociaCompleta(page, {
      relojMadrid: true, bono: null, cuota: true,
      ajustar: (f) => {
        conZona(f);
        (f.socia as { reservas: unknown[] }).reservas = [{ id: 'res-2', socioId: SOCIO_ID, sesionId: SESION_ID, estado: 'LISTA_ESPERA', creadoEn: '2026-08-01T09:00:00Z' }];
      },
    });
    // Después del andamiaje: la última ruta registrada es la que contesta.
    await page.route('**/api/public/cobertura-reserva', (r) => r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ puede: true, estado: 'LISTA_ESPERA', paga: { origen: 'ninguno' }, avisoEspera: aviso }),
    }));
    await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
    const cv = page.getByTestId('como-vienes');
    await expect(cv).toContainText(aviso, { timeout: 45_000 });
    await expect(cv).not.toContainText('Incluida en tu cuota');
    await expect(page.locator('[data-fila="cancelacion"]')).not.toContainText('sesión');
  });

  test('cuota + bono acotado a Reformer: la tarjeta y la hoja dicen CUOTA (la mensual gana), y una sola vez', async ({ page }) => {
    await abrir(page, { bono: null, cuotaYBonoAcotado: true });
    await expect(page.getByTestId('como-vienes')).toContainText('Incluida en tu cuota');
    await expect(page.getByTestId('pago-corto')).toHaveCount(0);
    // A quien viene con su cuota no se le habla de sesiones devueltas.
    await expect(page.locator('[data-fila="cancelacion"]')).not.toContainText('sesión');
    await page.getByRole('button', { name: /^Reservar ahora$/ }).click();
    const hoja = page.getByRole('dialog', { name: 'Reservar clase' });
    await expect(hoja.getByText('Incluida en tu cuota')).toHaveCount(1);
    await expect(hoja.getByLabel('A pagar hoy: 0,00 €')).toBeVisible();
    // Sin la hora escrita: la clase se pinta en el huso del dispositivo (en CI, UTC).
    await expect(hoja.getByRole('button', { name: /^Confirmar \d{2}:\d{2} con tu cuota$/ })).toBeVisible();
    await expect(page.getByText(/Te quedan/)).toHaveCount(0);
  });

  test('su clase fija: «Tu clase fija · incluida en tu cuota», dicho UNA vez en la ficha', async ({ page }) => {
    await abrir(page, { bono: null, cuota: true, reservaFija: true });
    const cv = page.getByTestId('como-vienes');
    await expect(cv).toContainText('Tu clase fija · incluida en tu cuota');
    await expect(page.getByTestId('pago-corto')).toHaveCount(0);
    await expect(page.getByText(/incluida en tu cuota/i)).toHaveCount(1);
    // Ni «no se devuelve la sesión» a quien no gasta sesiones.
    await expect(page.getByText(/no se devuelve la sesión/i)).toHaveCount(0);
  });

  test('su clase fija sin cuota: solo «Tu clase fija», sin prometer quién la paga', async ({ page }) => {
    await abrir(page, { bono: null, reservaFija: true });
    const cv = page.getByTestId('como-vienes');
    await expect(cv).toContainText('Tu clase fija');
    await expect(cv).not.toContainText('Incluida');
  });

  test('una reserva normal ya hecha: no se dice con qué se pagó (no se sabe)', async ({ page }) => {
    await abrir(page, { reservada: true });
    await expect(page.locator('[data-fila="plazas"]')).toBeVisible();
    await expect(page.getByTestId('como-vienes')).toHaveCount(0);
  });

  test('bono que no cubre: la tarjeta lo dice con sus palabras, y la frase de la hoja sale UNA vez', async ({ page }) => {
    await abrir(page, { bonoQueNoCubre: true });
    await expect(page.getByTestId('como-vienes')).toContainText('Tu Bono Mat no sirve para Reformer');
    await page.getByRole('button', { name: /^Reservar ahora$/ }).click();
    await expect(page.getByText(/tu bono no incluye este tipo de clase/i)).toHaveCount(1);
  });

  test('«Cómo llegar» abre Mapas con la dirección y la ciudad del estudio', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __abiertos: string[] };
      w.__abiertos = [];
      window.open = ((u?: string | URL) => { w.__abiertos.push(String(u)); return null; }) as typeof window.open;
    });
    await abrir(page);
    await page.locator('[data-fila="donde"]').getByRole('button', { name: /Cómo llegar/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __abiertos: string[] }).__abiertos.length)).toBeGreaterThan(0);
    const [url] = await page.evaluate(() => (window as unknown as { __abiertos: string[] }).__abiertos);
    expect(url).toMatch(/^https:\/\/maps\.(apple|google)\.com\/\?q=Calle%20Test%201%2C%20M%C3%A1laga$/);
  });

  test('«Escribe al estudio» lleva a la bandeja de mensajes', async ({ page }) => {
    await abrir(page);
    await expect(page.getByTestId('escribe-al-estudio')).toHaveAttribute('href', `${base}/mensajes`);
  });

  test('con la clase empezada: ni compartir, ni «Quedan», ni ningún «Reservar»', async ({ page }) => {
    await abrir(page, { ajustar: () => {} });
    await page.clock.setFixedTime(new Date('2026-08-12T10:30:00+02:00'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('reserva-cerrada')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('compartir-clase')).toHaveCount(0);
    await expect(page.locator('[data-fila="plazas"]')).toHaveText('10 plazas');
    await expect(page.getByRole('button', { name: /^Reservar/ })).toHaveCount(0);
  });

  test('en escritorio, las dos columnas: los datos a la izquierda y el resto a la derecha', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await abrir(page);
    const a = await page.locator('[data-bloque="a"]').boundingBox();
    const b = await page.locator('[data-bloque="b"]').boundingBox();
    expect(b!.x, 'el bloque B no va a la derecha del A').toBeGreaterThanOrEqual(a!.x + a!.width - 1);
  });
});
