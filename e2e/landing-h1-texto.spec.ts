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
