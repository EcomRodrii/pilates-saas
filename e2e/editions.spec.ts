import { expect, test, type Page } from '@playwright/test';
import { novedadesQueYaEstan } from '../lib/editions/2027/contenido';
import { PREGUNTAS_2027 } from '../lib/editions/2027/preguntas';
import { leerMedidas, medirCarga } from './editions-medidas';

// Tentare Editions 2027: la puerta de publicación de extremo a extremo (proxy.ts + /api/editions/vista-previa) y la página
// en vista previa. La clave es la de prueba que playwright.config.ts pasa al servidor; sin aprobación, nadie más la ve.
const CLAVE = 'e2e-editions-vista-previa-clave-de-prueba-0001';

async function entrarEnVistaPrevia(page: Page) {
  // La clave va por un formulario POST, nunca en la URL: así no queda en el historial, los registros ni los Referer.
  await page.goto('/api/editions/vista-previa?edicion=2027');
  await page.getByLabel('Clave').fill(CLAVE);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/editions\/2027$/);
  expect(page.url()).not.toContain(CLAVE);
}

test.describe('Tentare Editions — puerta de publicación', () => {
  test('sin vista previa, la edición, el archivo y sus imágenes no existen', async ({ request }) => {
    for (const ruta of ['/editions/2027', '/editions', '/editions/2027/capturas/app-inicio-390.webp']) {
      const r = await request.get(ruta, { maxRedirects: 0 });
      expect(r.status(), ruta).toBe(404);
    }
    // La de Invierno 26 sigue publicada en su ruta de siempre.
    expect((await request.get('/edicion/invierno-26')).status()).toBe(200);
  });

  test('una clave equivocada por el formulario no abre nada', async ({ page }) => {
    await page.goto('/api/editions/vista-previa?edicion=2027');
    await page.getByLabel('Clave').fill('otra-clave-que-no-es-la-buena-000000');
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/editions/vista-previa')),
      page.getByRole('button', { name: 'Entrar' }).click(),
    ]);
    expect(res.status()).toBe(401);
    expect(res.headers()['set-cookie'] ?? '').not.toContain('tentare_editions_vp=');
    await expect(page.getByRole('alert')).toContainText('no abre');
    expect((await page.request.get('/editions/2027', { maxRedirects: 0 })).status()).toBe(404);
  });

  test('el enlace antiguo con la clave en la URL no da acceso, ni con la clave buena', async ({ request }) => {
    const r = await request.get(`/api/editions/vista-previa?clave=${CLAVE}&edicion=2027`, { maxRedirects: 0 });
    expect(r.status()).toBe(404);
    expect(r.headers()['set-cookie'] ?? '').not.toContain('tentare_editions_vp');
    expect(await r.text()).not.toContain(CLAVE);
    // Y la edición sigue cerrada para esa misma sesión.
    for (const ruta of ['/editions/2027', '/editions']) {
      expect((await request.get(ruta, { maxRedirects: 0 })).status(), ruta).toBe(404);
    }
  });

  test('el formulario no lleva la clave a la URL y solo acepta envíos de este sitio', async ({ request }) => {
    const form = await request.get('/api/editions/vista-previa?edicion=2027');
    expect(form.status()).toBe(200);
    const html = await form.text();
    expect(html).toContain('method="post"');
    expect(html).toContain('type="password"');
    expect(form.headers()['x-robots-tag']).toContain('noindex');
    // Con no-referrer el navegador envía el formulario con `Origin: null` y el POST lo rechaza: en producción daba 404
    // aun con la clave buena (en local el proxy pisaba la cabecera y no se veía).
    expect(form.headers()['referrer-policy']).not.toBe('no-referrer');
    const sinOrigen = await request.post('/api/editions/vista-previa', {
      form: { clave: CLAVE, edicion: '2027' }, headers: { Origin: 'null' }, maxRedirects: 0,
    });
    expect(sinOrigen.status()).toBe(404);
    // Un POST desde otro origen no deja cookie aunque traiga la clave buena.
    const ajeno = await request.post('/api/editions/vista-previa', {
      form: { clave: CLAVE, edicion: '2027' }, headers: { Origin: 'https://otro-sitio.example' }, maxRedirects: 0,
    });
    expect(ajeno.status()).toBe(404);
    expect(ajeno.headers()['set-cookie'] ?? '').not.toContain('tentare_editions_vp=');
    // El destino sale del registro: un slug inventado lleva al archivo, nunca a una URL de fuera.
    const raro = await request.post('/api/editions/vista-previa', {
      form: { clave: CLAVE, edicion: 'https://malo.example' }, maxRedirects: 0,
    });
    expect(raro.status()).toBe(303);
    expect(new URL(raro.headers()['location'], 'http://x').pathname).toBe('/editions');
  });

  test('con la vista previa se ve entera, sin indexar y con el aviso de que no está publicada', async ({ page }) => {
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    await entrarEnVistaPrevia(page);

    const doc = await page.request.get('/editions/2027');
    expect(doc.headers()['x-robots-tag']).toContain('noindex');
    expect(doc.headers()['cache-control']).toContain('no-store');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Conecta');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('a tu cliente');
    await expect(page.getByText('Vista previa privada')).toBeVisible();
    // Los 8 capítulos, con su ancla.
    for (const id of ['en-su-bolsillo', 'te-encuentran', 'comunidad', 'tu-dia-a-dia', 'membresias-y-pagos', 'crecimiento', 'tu-marca', 'confianza']) {
      await expect(page.locator(`section#${id}`)).toHaveCount(1);
    }
    expect(errores).toEqual([]);
  });

  test('el archivo en vista previa enseña la edición 2027 sin publicar y la de Invierno 26', async ({ page }) => {
    await entrarEnVistaPrevia(page);
    await page.goto('/editions');
    // La estantería: tocar una portada la saca de la balda y otra vez le da la vuelta; «Abrir» entra.
    const escaparate = page.locator('.fe-escaparate');
    await expect(escaparate.getByText(/Vista previa · sin aprobar/)).toBeVisible();
    await expect(escaparate.getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', '/editions/2027');
    await escaparate.getByRole('button', { name: 'Detalles' }).click();
    const balda = page.locator('.fe-balda');
    const disco = balda.getByRole('button', { name: /Tentare Editions 2027/ });
    await expect(disco).toHaveAttribute('aria-pressed', 'true');
    // El reverso: lo que trae, por nombre de producto, y el QR a la edición.
    await expect(disco.getByText('Buscador en la web')).toBeVisible();
    await expect(disco.getByRole('img', { name: /Código QR a .*\/editions\/2027/ })).toBeVisible();
    await disco.click();
    await expect(disco).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(escaparate.getByRole('button', { name: 'Detalles' })).toBeVisible();
    // La otra se saca de la balda con el teclado.
    await balda.getByRole('button', { name: /Invierno 26/ }).focus();
    await page.keyboard.press('Enter');
    await expect(escaparate.getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', '/edicion/invierno-26');
  });

  test('cada página de Editions lleva su propio icono de pestaña', async ({ page, request }) => {
    // El icono de una edición sin publicar tampoco existe para nadie: la delataría.
    expect((await request.get('/editions/2027/icon1.png', { maxRedirects: 0 })).status()).toBe(404);

    await entrarEnVistaPrevia(page);
    const iconos = async (ruta: string) => {
      await page.goto(ruta);
      const enlaces = page.locator('link[rel="icon"], link[rel="apple-touch-icon"]');
      await expect(enlaces.first()).toBeAttached();
      return enlaces.evaluateAll((ls) => ls.map((l) => new URL((l as HTMLLinkElement).href).pathname).sort());
    };
    const suyos = (carpeta: string) => ['apple-icon', 'icon1', 'icon2', 'icon3', 'icon4'].map((n) => `${carpeta}/${n}.png`);
    for (const ruta of ['/editions/2027', '/editions', '/edicion/invierno-26']) {
      expect(await iconos(ruta), ruta).toEqual(suyos(ruta));
      const r = await page.request.get(`${ruta}/icon3.png`);
      expect(r.headers()['content-type'], ruta).toContain('image/png');
    }
  });

  test('el resto de la web conserva el icono de Tentare', async ({ request }) => {
    const html = await (await request.get('/ayuda/novedades')).text();
    const iconos = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"?]+)/g)].map((m) => m[1]).sort();
    expect(iconos).toEqual(['/apple-icon.png', '/icon.svg', '/icon1.png', '/icon2.png', '/icon3.png', '/icon4.png']);
  });

  test('salir de la vista previa la vuelve a cerrar', async ({ page }) => {
    await entrarEnVistaPrevia(page);
    await page.goto('/api/editions/vista-previa?salir=1');
    const r = await page.request.get('/editions/2027', { maxRedirects: 0 });
    expect(r.status()).toBe(404);
  });
});

test.describe('Tentare Editions 2027 — la página', () => {
  // Hasta que está el índice, que es lo último: antes, contar o leer la página da lo que haya llegado.
  test.beforeEach(async ({ page }) => { await entrarEnVistaPrevia(page); await expect(page.locator('#indice')).toBeAttached(); });

  test('las pantallas son capturas reales del producto, todas cargan y solo la portada va por delante', async ({ page }) => {
    // Nada redibujado a mano: son capturas de la web, la app, Manager, el panel y el correo (e2e/editions-capturas.spec.ts).
    const imgs = page.locator('main img[src*="/capturas/"]');
    await expect.poll(() => imgs.count()).toBeGreaterThanOrEqual(25);
    const datos = await imgs.evaluateAll((els) => (els as HTMLImageElement[]).map((e) => ({ src: e.getAttribute('src')!, alt: e.alt, ancho: e.getAttribute('width'), alto: e.getAttribute('height'), carga: e.loading })));
    for (const d of datos) {
      expect(d.src).toMatch(/^\/editions\/2027\/capturas\/(app|panel|web|manager|correo)-[a-z-]+-\d+\.webp$/);
      expect(d.alt.length, d.src).toBeGreaterThan(20);
      expect(Number(d.ancho) * Number(d.alto), d.src).toBeGreaterThan(0);
      expect(d.carga, d.src).toBe('lazy');
    }
    for (const src of new Set(datos.map((d) => d.src))) expect((await page.request.get(src)).status(), src).toBe(200);
  });

  test('las cinco escenas, en orden, y las disciplinas cambian lo que se ve', async ({ page }) => {
    const ids = await page.locator('main .fe27-escena').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(['descubrir', 'reservar', 'contratar', 'llegar', 'gestionar']);
    const visible = () => page.locator('#descubrir img[data-captura]').evaluateAll((els) => els.filter((e) => getComputedStyle(e).opacity !== '0' && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getAttribute('data-captura')));
    await expect.poll(visible).toEqual(['reformer']);
    await page.locator('#descubrir').getByRole('radio', { name: 'Yoga' }).check({ force: true });
    await expect.poll(visible).toEqual(['yoga']);
    // Radios nativos: las flechas también las cambian.
    await page.keyboard.press('ArrowRight');
    await expect.poll(visible).toEqual(['barre']);
  });

  test('el índice se busca y se filtra, y dice qué está disponible y qué no', async ({ page }) => {
    const indice = page.locator('#indice');
    const filas = indice.locator('.fe27-lista li');
    const cuenta = indice.getByRole('status').first();
    const todas = await filas.count();
    // El mismo número que la portada; lo que aún no está se cuenta aparte.
    const yaEstan = Number((await page.locator('.fe27-portada-pie').innerText()).match(/(\d+) novedades/)?.[1]);
    await expect(cuenta).toHaveText(`${yaEstan} novedades y ${todas - yaEstan} próximamente`);
    // La lista de filtros funciona cuando la página ya responde: se escribe hasta que lo hace.
    await expect(async () => {
      await indice.getByRole('searchbox').fill('wellhub');
      await expect(filas).toHaveCount(1, { timeout: 1000 });
    }).toPass();
    await expect(filas.first()).toContainText('Próximamente');
    await expect(cuenta).toHaveText(`1 de ${todas}`);
    await indice.getByRole('searchbox').fill('nada que exista aquí');
    await expect(filas).toHaveCount(0);
    await indice.getByRole('button', { name: 'Quitar los filtros' }).click();
    await expect(filas).toHaveCount(todas);
    await indice.getByRole('combobox', { name: 'Estado' }).selectOption({ label: 'Próximamente' });
    await expect(filas).toHaveCount(1);
  });

  test('copiar el enlace de una novedad deja su dirección en el portapapeles', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    // Por su clase y no por su nombre: al copiar, «Copiar enlace» pasa a decir «Enlace copiado».
    const boton = page.locator('#apariencia .fe27-copiar');
    await expect(boton).toHaveAccessibleName(/Copiar enlace/);
    await expect(async () => {
      await boton.click();
      await expect(boton).toContainText('Enlace copiado', { timeout: 1000 });
    }).toPass();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/editions\/2027#apariencia$/);
  });

  test('las correcciones van aparte, plegadas, y se abren con el teclado', async ({ page }) => {
    const detalle = page.locator('#correcciones');
    await expect(detalle).not.toHaveAttribute('open', '');
    await detalle.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(detalle.getByRole('listitem').first()).toBeVisible();
  });

  test('ningún enlace de la página apunta a un ancla que no existe', async ({ page }) => {
    const rotos = await page.evaluate(() => [...document.querySelectorAll('main a[href^="#"]')].map((a) => a.getAttribute('href')!.slice(1)).filter((id) => id && !document.getElementById(id)));
    expect(rotos).toEqual([]);
  });

  test('lo que leen los buscadores es lo que se ve: cada novedad con su ancla y cada pregunta con su respuesta', async ({ page }) => {
    const leido = await page.evaluate(() => {
      const bloques = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent!));
      const de = (tipo: string) => bloques.find((b) => b['@type'] === tipo);
      const texto = document.querySelector('#preguntas')!.textContent!;
      const novedades = de('CollectionPage').mainEntity.itemListElement as Array<{ url: string }>;
      const preguntas = de('FAQPage').mainEntity as Array<{ name: string; acceptedAnswer: { text: string } }>;
      return {
        migas: de('BreadcrumbList').itemListElement.length,
        novedades: novedades.length,
        sinAncla: novedades.filter((n) => !document.getElementById(new URL(n.url).hash.slice(1))).map((n) => n.url),
        preguntas: preguntas.length,
        noSeVen: preguntas.filter((q) => !texto.includes(q.name) || !texto.includes(q.acceptedAnswer.text)).map((q) => q.name),
      };
    });
    expect(leido).toEqual({ migas: 3, novedades: novedadesQueYaEstan().length, sinAncla: [], preguntas: PREGUNTAS_2027.length, noSeVen: [] });
  });

  test('un enlace directo lleva a su novedad', async ({ page }) => {
    await page.goto('/editions/2027#apariencia');
    await expect(page.locator('#apariencia h3')).toBeInViewport();
  });

  test('en el móvil no hay scroll horizontal y la barra de capítulos abre su hoja', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(ancho).toBeLessThanOrEqual(0);
    await page.locator('#tu-dia-a-dia').scrollIntoViewIfNeeded();
    const boton = page.locator('.fe-barra-movil');
    await expect(boton).toBeVisible();
    await boton.click();
    const hoja = page.getByRole('dialog');
    await expect(hoja).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(hoja).toBeHidden();
  });

  test('con movimiento reducido nada gira ni flota', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    for (const sel of ['.fe27-pegatina-giro', '.fe27-mural-hilo path', '.fe27-chip']) {
      const el = page.locator(sel).first();
      if (await el.count()) expect(await el.evaluate((n) => getComputedStyle(n).animationName)).toBe('none');
    }
  });

  for (const [ancho, alto] of [[390, 844], [768, 1024], [1440, 900]]) {
    test(`a ${ancho} px nada se sale por los lados ni salta al cargar y bajar`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await medirCarga(page);
      await page.goto('/editions/2027');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 700) {
          window.scrollTo({ top: y, behavior: 'instant' });
          await new Promise((r) => setTimeout(r, 40));
        }
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect((await leerMedidas(page)).cls).toBeLessThan(0.1);
    });
  }
});
