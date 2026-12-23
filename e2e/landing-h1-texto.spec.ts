import { test, expect } from '@playwright/test';

// El HTML del servidor contiene el encabezado real. Los spans de la home
// son presentación, no una dependencia de la hidratación para leer el texto.
test('la home trae su h1 con texto en el HTML del servidor', async ({ page }) => {
  const res = await page.request.get('/');
  expect(res.ok()).toBeTruthy();
  const html = await res.text();
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  expect(h1).toBeDefined();
  const texto = h1?.replace(/<[^>]*>/g, '').trim();
  expect(texto).toMatch(/software de gestión para estudios de pilates/i);
});

test('la home publica datos de software y FAQ, sin marcar un vídeo ausente', async ({ page }) => {
  const res = await page.request.get('/');
  expect(res.ok()).toBeTruthy();
  const html = await res.text();
  const nodos = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => JSON.parse(m[1]));
  expect(nodos.some((n) => n['@type'] === 'SoftwareApplication')).toBeTruthy();
  expect(nodos.some((n) => n['@type'] === 'FAQPage')).toBeTruthy();
  const videos = nodos.filter((n) => n['@type'] === 'VideoObject');
  if (videos.length) {
    expect(html).toMatch(/<video\b[^>]*>[\s\S]*?<\/video>/i);
  }
});

test.describe('Recorrido comercial en HTML sin JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  const destino = '/soluciones/programa-de-gestion-para-estudio-de-pilates';
  const guia = '/recursos/como-gestionar-un-estudio-de-pilates';
  for (const ruta of [
    '/', '/funcionalidades', '/soluciones/estudio-de-pilates-reformer', guia,
    '/recursos/mejor-software-para-estudios-de-pilates',
    '/recursos/requisitos-para-abrir-un-estudio-de-pilates',
    '/recursos/software-pilates-gratis', destino,
  ]) {
    test('se puede rastrear ' + ruta, async ({ page }) => {
      const respuesta = await page.goto(ruta, { waitUntil: 'domcontentloaded' });
      expect(respuesta?.status()).toBe(200);
      expect(respuesta?.headers()['x-robots-tag'] ?? '').not.toMatch(/\b(noindex|none)\b/i);
      await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', ruta === '/' ? 'https://www.tentare.app' : 'https://www.tentare.app' + ruta);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(/\S/);
      const directivas = await page.locator('meta[name="robots" i], meta[name="googlebot" i]').evaluateAll(
        (tags) => tags.map((tag) => tag.getAttribute('content')).join(' '),
      );
      expect(directivas).not.toMatch(/\b(noindex|none)\b/i);
      const href = ruta === destino ? '/precios' : destino;
      const zona = ruta === guia ? 'aside ' : '';
      await expect(page.locator(zona + 'a[href="' + href + '"]:not(nav a, footer a, header a)').first()).toHaveText(/\S/);
      await expect(page.locator('body')).not.toContainText('](' + destino + ')');
    });
  }
});

test('sitemap público conserva Network sin los destinos que redirigen al panel', async ({ request }) => {
  const res = await request.get('/sitemap.xml', { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const rutas = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  expect(rutas).toContain('/network');
  expect(rutas).toContain('/network/instructoras');
  for (const ruta of ['/network/crear-perfil', '/network/terminos', '/network/privacidad']) {
    expect(rutas).not.toContain(ruta);
  }
});

test('las guías y el blog permiten vistas previas grandes en el HTML inicial', async ({ request }) => {
  for (const ruta of [
    '/recursos/mejor-software-para-estudios-de-pilates',
    '/recursos/checklist-elegir-software-estudio',
    '/blog',
  ]) {
    const res = await request.get(ruta, { maxRedirects: 0 });
    expect(res.status(), ruta).toBe(200);
    const html = await res.text();
    const etiquetas = (html.match(/<meta\b[^>]+>/gi) ?? [])
      .filter((tag) => /\bname=["'](?:robots|googlebot)["']/i.test(tag))
      .map((tag) => tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? '');
    const reglas = [...etiquetas, res.headers()['x-robots-tag'] ?? ''].join(', ');
    expect(reglas, ruta).toMatch(/\bmax-image-preview:\s*large\b/i);
    expect(reglas, ruta).not.toMatch(/\b(?:noindex|noimageindex|none|nosnippet)\b|max-image-preview:\s*standard\b/i);
  }
});

test('desde la comparativa se pueden revisar ejemplos de migración sin registro ni JavaScript', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, reducedMotion: 'reduce' });
  try {
    // La prueba cubre dos documentos, sus estilos y los controles HTML nativos.
    await page.route('**/*', (route) =>
      ['image', 'media'].includes(route.request().resourceType()) ? route.abort() : route.fallback(),
    );
    await page.goto('/comparativa/tentare-vs-timp', { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Ver cómo migrar', exact: true }).click();
    const ejemplos = page.locator('#ejemplos-migracion');
    await expect(ejemplos).toBeInViewport();
    await expect(ejemplos.locator('details')).toHaveCount(4);
    await ejemplos.locator('summary').first().click();
    await expect(ejemplos.getByText('Fila 5 · Email no válido')).toHaveCount(2);
    await expect(ejemplos.getByText(/4 de 5 filas válidas/).first()).toBeVisible();
    await ejemplos.getByRole('link', { name: /Revisar saldos/ }).click();
    const controles = page.locator('#comprobar-migracion input[type=checkbox]');
    await expect(controles).toHaveCount(6);
    await controles.first().check();
    await expect(controles.first()).toBeChecked();
  } finally {
    await page.close();
  }
});

test('la comparativa calcula la cuota con el límite gratuito, extras y coma decimal', async ({ page }) => {
  await page.goto('/comparativa/tentare-vs-timp', { waitUntil: 'domcontentloaded' });
  const zona = page.locator('#coste-cambio');
  const reservas = zona.getByLabel(/Reservas de los últimos/);
  const factura = zona.getByLabel(/Cuota actual/);
  const total = zona.getByRole('status');
  await reservas.fill('150');
  await factura.fill('85,50');
  await expect(total).toContainText('85,50 € menos');
  await reservas.fill('151');
  await expect(total).toContainText('56,50 € menos');
  await zona.getByLabel(/Sustituciones automáticas/).check();
  await expect(total).toContainText('44,50 € menos');
  await factura.fill('10');
  await expect(total).toContainText('31,00 € más');
  await factura.fill('41');
  await expect(total).toContainText('misma');
  await zona.getByLabel(/Redacción con IA/).check();
  await zona.getByLabel(/Oportunidades y Autopilot/).check();
  await expect(total).toContainText('Estudio · 79,00 €');
  await expect(zona.getByRole('link', { name: 'Crear mi estudio' })).toHaveAttribute('href', '/crear-estudio');
  await factura.fill('-1');
  await expect(total).not.toContainText('más');
  await expect(zona.getByRole('link')).toHaveCount(0);
  await reservas.fill('1.5');
  await expect(total).toBeEmpty();
});
