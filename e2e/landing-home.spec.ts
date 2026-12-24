import { test, expect, type Page } from '@playwright/test';

// La home nueva (nov-2026, el diseño de Figma): que se ve entera y sin desbordes, que la cabecera lleva el logotipo oficial y la
// navegación exacta y se comporta como la isla (se encoge al bajar y se alarga al subir), que el menú del móvil funciona, que el <h1>
// empieza por texto, que las preguntas son las reales (y las del JSON-LD), que las fotos cargan y que el pie solo enlaza lo que existe.

// Sin el popup de «Empezar gratis» por en medio (aparece al bajar por la página y taparía los clics): como en el resto de specs de la web.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tentare:intro-vista', String(Date.now()));
    localStorage.setItem('tentare:popup-empezar', JSON.stringify({ vistas: 1, ultimaVista: 1, cerradoEn: null, convertido: true }));
  });
});

/** Baja (o sube) `px` con el scroll del navegador: la rueda del ratón no existe en WebKit móvil. */
const desplazar = (page: Page, px: number) => page.evaluate(y => window.scrollBy(0, y), px);

async function hidratada(page: Page) {
  // El oyente de scroll y el menú los pone React al hidratar: hasta entonces la rueda y el botón no hacen nada.
  await page.waitForFunction(() => Object.keys(document.querySelector('.lf-hamburguesa') ?? {}).some(k => k.startsWith('__react')), null, { timeout: 60_000 });
  await page.waitForTimeout(400);
}

for (const [nombre, ancho, alto] of [['móvil', 390, 844], ['tableta', 820, 1180], ['escritorio', 1440, 900]] as const) {
  test(`${nombre}: la home se ve completa y sin desbordes`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    const r = await page.goto('/', { waitUntil: 'load' });
    expect(r?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Tu estudio sigue funcionando aunque sueltes el móvil.');
    for (const sel of ['.lf-heroe', '#funciones', '#producto', '#app', '#cambiar', '.lf-cta', '#precio', '#faq', '#contacto', 'footer.w-pie']) {
      await expect(page.locator(sel).first(), sel).toBeAttached();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'se sale de lado').toBeLessThanOrEqual(0);
    // El héroe ocupa todo el ancho.
    expect(await page.locator('.lf-heroe').evaluate(e => Math.round(e.getBoundingClientRect().width))).toBe(ancho);
  });
}

test('el <h1> empieza por texto en el HTML del servidor: la categoría en pequeño y la promesa dentro', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  expect(html).toMatch(/<h1[^>]*>\s*<span class="lf-h1-categoria">Software de gestión para estudios de Pilates, Yoga y Barre<\/span>/);
  expect(html).toContain('Tu estudio sigue funcionando');
});

test('cabecera: logotipo oficial y navegación exacta, sin «Sobre nosotros»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.locator('.lf-cabecera a.lf-marca svg.t-logo')).toBeVisible();
  expect(await page.locator('.lf-cabecera .lf-menu a').allInnerTexts()).toEqual(['Inicio', 'Producto', 'Precios', 'Soluciones']);
  expect((await page.locator('.lf-cabecera').innerText()).toLowerCase()).not.toContain('sobre nosotros');
  await expect(page.locator('.lf-cabecera-barra .lf-acceso-empezar')).toHaveAttribute('href', '/crear-estudio');
  await expect(page.locator('.lf-cabecera-barra .lf-acceso-login')).toHaveAttribute('href', '/login');
});

test('cabecera: al bajar se encoge a logo + botón y al subir se alarga', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  await hidratada(page);
  const barra = page.locator('.lf-cabecera-barra');
  await expect(barra).not.toHaveAttribute('data-compacta', /.*/);
  const ancho = async () => (await barra.boundingBox())!.width;
  const abierta = await ancho();
  for (let i = 0; i < 6; i++) { await desplazar(page, 250); await page.waitForTimeout(120); }
  await expect(barra).toHaveAttribute('data-compacta', '');
  await expect.poll(ancho).toBeLessThan(abierta * 0.6);
  for (let i = 0; i < 4; i++) { await desplazar(page, -250); await page.waitForTimeout(120); }
  await expect(barra).not.toHaveAttribute('data-compacta', /.*/);
  await expect.poll(ancho).toBeGreaterThan(abierta * 0.95);
});

test('móvil: el menú abre, se cierra con Esc y las fotos cargan', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  await hidratada(page);
  await page.getByRole('button', { name: 'Abrir el menú' }).click();
  await expect(page.getByRole('navigation', { name: 'Principal (móvil)' }).getByRole('link', { name: 'Soluciones' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Abrir el menú' })).toHaveAttribute('aria-expanded', 'false');
  // Todas las fotos (hierba, panel, las del día, las capturas del producto, comunidad, retrato) salen de public/landing-nueva, con alt y cargadas.
  // Las fotos de más abajo son `loading="lazy"`: se piden todas, para no depender de cuánto tarda el recorrido.
  await page.$$eval('.lf picture img', ims => ims.forEach(i => { (i as HTMLImageElement).loading = 'eager'; }));
  await expect.poll(() => page.$$eval('.lf picture img', ims => ims.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.currentSrc || i.src)), { message: 'fotos que no cargan', timeout: 30_000 }).toEqual([]);
  expect(await page.$$eval('.lf picture img', ims => ims.length)).toBeGreaterThanOrEqual(9);
  expect(await page.$$eval('.lf picture img', ims => ims.filter(i => !i.hasAttribute('alt')).length)).toBe(0);
  expect(errores).toEqual([]);
});

test('el panel por dentro: cada pestaña enseña su captura, también con el teclado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  await hidratada(page);
  const seccion = page.locator('#producto');
  await seccion.scrollIntoViewIfNeeded();
  const visible = seccion.locator('[role="tabpanel"]:not([hidden])');
  await expect(visible).toHaveCount(1);
  await seccion.getByRole('tab', { name: 'Cobros' }).click();
  await expect(visible.locator('img')).toHaveAttribute('src', /cobros-cuotas-software-/);
  await expect.poll(() => visible.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(seccion.getByRole('tab', { name: 'Clientes' })).toHaveAttribute('aria-selected', 'true');
  await expect(visible.locator('img')).toHaveAttribute('src', /clientes-bonos-software-/);
});

test('móvil: el día se desliza dentro de su fila, sin mover la página, y el panel enseña la pantalla del móvil', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  const fila = page.locator('.lf-dia-fila');
  expect(await fila.evaluate(e => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.locator('#producto .lf-captura').first().scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('#producto .lf-captura img').first().evaluate((i: HTMLImageElement) => i.currentSrc)).toMatch(/calendario-clases-software-estudio-pilates-movil-/);
});

test('el héroe: la foto carga con prioridad, el botón principal es empezar gratis y la demo lleva a un sitio que existe', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });
  const fondo = page.locator('.lf-heroe .lf-fondo img');
  await expect(fondo).toHaveAttribute('fetchpriority', 'high');
  await expect(fondo).toHaveAttribute('loading', 'eager');
  await expect(page.locator('.lf-heroe-botones').getByRole('link').first()).toHaveAccessibleName('Empezar gratis');
  await expect(page.locator('.lf-heroe').getByRole('link', { name: 'Empezar gratis' })).toHaveAttribute('href', '/crear-estudio');
  const demo = page.locator('.lf-heroe').getByRole('link', { name: '¿Prefieres que te lo enseñe?' });
  expect(['/demo', '#contacto']).toContain(await demo.getAttribute('href'));
});

// El alta vive en otro origen (admin.tentare.app): el `sessionStorage` de la web no llega, así que de qué botón venía y con qué
// campaña tiene que ir en la dirección y quedar guardado AL LLEGAR (lib/landing/paso-al-alta.ts). Se entra con `utm_*`, que además
// han de sobrevivir al clic.
test('de la home al alta: el botón y la campaña viajan en la dirección y quedan donde el alta los lee', async ({ page }) => {
  await page.goto('/?utm_source=chatgpt.com&utm_campaign=e2e&fbclid=no-pasa', { waitUntil: 'load' });
  await hidratada(page);
  await page.locator('.lf-heroe').getByRole('link', { name: 'Empezar gratis' }).click();
  await page.waitForURL(/\/crear-estudio\?/);
  const destino = new URL(page.url());
  expect(Object.fromEntries(destino.searchParams)).toEqual({ desde: 'hero', ia: 'chatgpt', utm_source: 'chatgpt.com', utm_campaign: 'e2e' });
  // Esa misma dirección en una pestaña sin memoria (como en el otro dominio).
  const otra = await page.context().newPage();
  await otra.goto(`${destino.pathname}${destino.search}`, { waitUntil: 'load' });
  await expect.poll(() => otra.evaluate(() => [sessionStorage.getItem('tentare:alta-desde'), sessionStorage.getItem('tentare:origen-ia')]))
    .toEqual(['hero', 'chatgpt']);
});

// El LCP de la home en móvil era la foto de 389 KB (ampliada a 2400 px) y salía a 11 s en laboratorio (4G lenta, CPU ×4): un móvil con
// `object-fit: cover` solo enseña ~485 px de ancho del original. Ahora ≤ 600 px pide el recorte vertical de 40 KB.
test('el héroe pide la foto que le toca: en móvil el recorte vertical, en escritorio la grande', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  const fondo = page.locator('.lf-heroe .lf-fondo img');
  await expect.poll(() => fondo.evaluate((i: HTMLImageElement) => i.currentSrc), { message: 'foto del héroe en móvil' }).toMatch(/textura-hierba-verde-movil-(400|600)\.(avif|webp)/);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => fondo.evaluate((i: HTMLImageElement) => i.currentSrc), { message: 'foto del héroe en escritorio' }).toMatch(/textura-hierba-verde-2400\.(avif|webp)/);
});

// La home anterior decía «sin tarjeta, sin permanencia» bajo los botones y la nueva lo perdió (auditoría de visibilidad, 13-nov-2026):
// quien duda de si empezar le compromete a algo tiene que leer, ahí mismo, lo que cuesta empezar. Sale de las constantes del plan gratis.
test('el héroe y la llamada final dicen lo que cuesta empezar: gratis hasta el tope de reservas, sin tarjeta, sin permanencia', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });
  const lineas = page.locator('.lf-garantia');
  await expect(lineas).toHaveCount(2);
  for (const l of await lineas.all()) {
    await expect(l).toContainText('Gratis hasta 150 reservas al mes');
    await expect(l).toContainText('Sin tarjeta');
    await expect(l).toContainText('Sin permanencia');
  }
  await expect(page.locator('.lf-heroe .lf-garantia')).toBeVisible();
});

test('las preguntas son las reales: las del JSON-LD, enteras y con su respuesta en el HTML', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  const jsons = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const faq = jsons.flatMap(j => (Array.isArray(j) ? j : [j])).find(j => j?.['@type'] === 'FAQPage');
  expect(faq, 'falta el FAQPage del JSON-LD').toBeTruthy();
  const decodifica = (t: string) => t.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  for (const q of faq.mainEntity) {
    expect(decodifica(html), q.name).toContain(q.name);
    expect(decodifica(html), q.acceptedAnswer.text.slice(0, 40)).toContain(q.acceptedAnswer.text.slice(0, 40));
  }
  expect(faq.mainEntity.length).toBeGreaterThanOrEqual(8);
  // Nada de botones al alta dentro de las preguntas.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#faq a[href="/crear-estudio"]')).toHaveCount(0);
});

test('el pie solo enlaza lo que existe: Instagram y LinkedIn (ni Facebook ni X) y los enlaces reales de la web', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });
  const pie = page.locator('footer.w-pie');
  await expect(pie.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', /linkedin\.com\/company\/tentare/);
  await expect(pie.getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', /instagram\.com\/tentareapp/);
  const externos = await pie.locator('a[href^="http"]').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).hostname));
  for (const h of externos) expect(h).not.toMatch(/facebook|twitter|x\.com/);
  await expect(pie.locator('[role="navigation"][aria-label="Mapa del sitio"]')).toHaveCount(1);
  expect((await pie.innerText()).toLowerCase()).not.toContain('sobre nosotros');
});

// El servidor dice si puede enviar (`GET /api/public/solicitar-demo`): sin clave de captcha o de correo en ese entorno, el formulario
// cae al `mailto:` de siempre en vez de pintar uno que nunca envía.
const listoParaRellenar = async (page: Page, disponible: boolean) => {
  await page.route('**/api/public/solicitar-demo', r => (r.request().method() === 'GET' ? r.fulfill({ json: { disponible } }) : r.fallback()));
  // Sin movimiento: el desplazamiento suave y la entrada al scroll mantienen el botón «no estable» y Playwright no lo pulsa.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForFunction(() => Object.keys(document.querySelector('form.lf-form') ?? {}).some(k => k.startsWith('__react')), null, { timeout: 60_000 });
  await page.getByLabel('Correo electrónico').fill('prueba@example.com');
};

test('el formulario de contacto, sin servidor que envíe, abre el correo con el mensaje y avisa', async ({ page }) => {
  await listoParaRellenar(page, false);
  await page.getByLabel('Nombre', { exact: true }).fill('Prueba');
  // `mailto:` no navega: se intercepta para no abrir ningún cliente de correo.
  await page.route(/^mailto:/, r => r.abort());
  await page.getByRole('button', { name: 'Pedir una demo' }).last().click();
  await expect(page.getByText('Se abre tu correo con el mensaje listo para enviar.')).toBeVisible();
});

test('el formulario de contacto envía al servidor y solo dice «recibido» cuando el servidor lo confirma', async ({ page }) => {
  await listoParaRellenar(page, true);
  const envios: Record<string, unknown>[] = [];
  await page.route('**/api/public/solicitar-demo', r => {
    if (r.request().method() !== 'POST') return r.fallback();
    envios.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true } });
  });
  await page.getByLabel('Nombre', { exact: true }).fill('Prueba');
  await page.getByRole('button', { name: 'Pedir una demo' }).last().click();
  await expect(page.getByText('Recibido. Te escribimos pronto.')).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({ email: 'prueba@example.com', nombre: 'Prueba', web: '' });
});

test('el formulario de contacto, si el servidor dice que no, no anuncia éxito y deja reintentar', async ({ page }) => {
  await listoParaRellenar(page, true);
  let intentos = 0;
  await page.route('**/api/public/solicitar-demo', r => {
    if (r.request().method() !== 'POST') return r.fallback();
    intentos++;
    return r.fulfill({ status: 503, json: { error: 'No hemos podido enviar tu mensaje ahora mismo.' } });
  });
  await page.getByRole('button', { name: 'Pedir una demo' }).last().click();
  await expect(page.locator('form.lf-form [role="alert"]')).toContainText('No hemos podido enviar tu mensaje');
  // Sin el contador, «no mintió» podría ser verdad por no haber intentado nada.
  expect(intentos).toBeGreaterThan(0);
  await expect(page.getByText('Recibido. Te escribimos pronto.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pedir una demo' }).last()).toBeEnabled();
});

test('todos los enlaces internos de la home responden 200', async ({ page, request, browserName }) => {
  test.skip(browserName === 'webkit', 'es una comprobación de servidor: con un motor basta');
  test.setTimeout(900_000);
  await page.goto('/', { waitUntil: 'load' });
  const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')!).filter(h => h.startsWith('/') && !h.startsWith('//')));
  const unicos = [...new Set(hrefs.map(h => h.split('#')[0]).filter(Boolean))];
  expect(unicos.length).toBeGreaterThan(20);
  const fallos: string[] = [];
  for (const h of unicos) {
    const r = await request.get(h, { timeout: 120_000, maxRedirects: 3 });
    if (r.status() >= 400) fallos.push(`${h} → ${r.status()}`);
  }
  expect(fallos).toEqual([]);
});
