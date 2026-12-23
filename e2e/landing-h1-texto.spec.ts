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
      await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', 'https://www.tentare.app' + ruta);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(/\S/);
      const directivas = await page.locator('meta[name="robots" i], meta[name="googlebot" i]').evaluateAll(
        (tags) => tags.map((tag) => tag.getAttribute('content')).join(' '),
      );
      expect(directivas).not.toMatch(/\b(noindex|none)\b/i);
      const href = ruta === destino ? '/precios' : destino;
      const zona = ruta === guia ? 'aside ' : '';
      await expect(page.locator(zona + 'a[href="' + href + '"]').first()).toHaveText(/\S/);
      await expect(page.locator('body')).not.toContainText('](' + destino + ')');
    });
  }
});
