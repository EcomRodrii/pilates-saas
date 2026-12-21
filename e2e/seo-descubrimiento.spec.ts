import { test, expect } from '@playwright/test';
import { urlDe } from '../lib/seo/paginas';

// Solo el build local de CI con datos ficticios. No consultar producción.
const pages = [
  { path: '/', answer: 'Cada reformer, una plaza' },
  { path: '/funcionalidades', answer: 'Tu web, tus datos y tus herramientas conectadas.' },
  { path: '/funcionalidades/bonos-y-membresias', answer: 'no es un cuarto plan de cobro' },
  { path: '/funcionalidades/plazas-fijas', answer: 'En automático, se revisan las reglas' },
  { path: '/sobre-tentare', answer: '¿Cómo gestiona Tentare las plazas fijas y las recuperaciones de Pilates?' },
  { path: '/soluciones', answer: 'Software para gestionar clases de barre' },
  { path: '/soluciones/estudio-de-pilates-reformer', answer: 'mes con cinco semanas' },
];
for (const { path, answer } of pages) {
  test(`${path}: canonical, indexabilidad, sitemap y respuesta sin JavaScript`, async ({ request }, testInfo) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    const canonical = [...html.matchAll(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/g)];
    expect(canonical.map(m => m[1])).toEqual([urlDe(path)]);
    expect(html).not.toMatch(/<meta[^>]*name="robots"[^>]*content="[^"]*noindex/);
    expect(response.headers()['x-robots-tag'] ?? '').not.toContain('noindex');
    const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/g, '');
    expect(visibleHtml).toContain(answer);
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain(`<loc>${urlDe(path)}</loc>`);
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain(`Sitemap: ${urlDe('/sitemap.xml')}`);
    await testInfo.attach(`seo-${path.split('/').pop()}.json`, {
      body: Buffer.from(JSON.stringify({ path, status: response.status(), canonical: canonical.map(m => m[1]), initialHtmlContainsAnswer: true, sitemapContainsUrl: true, robotsStatus: robots.status() }, null, 2)),
      contentType: 'application/json',
    });
  });
}

for (const width of [390, 1440]) {
  test(`contenido comercial y enlaces de ayuda a ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/soluciones#barre');
    const barre = page.locator('#barre');
    await expect(barre).toContainText('hace falta una cuota');
    await expect(barre.getByRole('link', { name: 'planes y límites vigentes' })).toHaveAttribute('href', '/precios');
    await barre.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await testInfo.attach(`barre-${width}.png`, { body: await page.screenshot(), contentType: 'image/png' });
    await page.goto('/soluciones/estudio-de-pilates-reformer');
    const heading = page.getByRole('heading', { name: '¿Cómo gestionar una cuota en un mes con cinco semanas?' });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
    await expect(page.getByRole('link', { name: 'el límite mensual de clases', exact: true })).toHaveAttribute('href', '/ayuda/bonos/limite-mensual-de-clases');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await testInfo.attach(`cuotas-${width}.png`, { body: await page.screenshot(), contentType: 'image/png' });
    await page.goto('/');
    const benefits = page.locator('.lf-beneficios');
    await benefits.scrollIntoViewIfNeeded();
    await expect(benefits).toContainText('Por qué elegir Tentare para tu estudio en España.');
    await expect(benefits.getByRole('link')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await testInfo.attach(`home-${width}.png`, { body: await benefits.screenshot(), contentType: 'image/png' });
    await page.goto('/funcionalidades#herramientas');
    const tools = page.locator('#herramientas');
    await tools.scrollIntoViewIfNeeded();
    await expect(tools.getByRole('heading', { level: 3 })).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await testInfo.attach(`producto-${width}.png`, { body: await tools.screenshot(), contentType: 'image/png' });
  });
}
