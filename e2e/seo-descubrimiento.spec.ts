import { test, expect } from '@playwright/test';

// Solo el build local de CI con datos ficticios. No consultar producción.
const paths = ['/soluciones', '/soluciones/estudio-de-pilates-reformer'];
for (const path of paths) {
  test(`${path}: canonical, indexabilidad, sitemap y respuesta sin JavaScript`, async ({ request }, testInfo) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    const canonical = [...html.matchAll(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/g)];
    expect(canonical.map(m => m[1])).toEqual([`https://www.tentare.app${path}`]);
    expect(html).not.toMatch(/<meta[^>]*name="robots"[^>]*content="[^"]*noindex/);
    expect(response.headers()['x-robots-tag'] ?? '').not.toContain('noindex');
    const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/g, '');
    expect(visibleHtml).toContain(path === '/soluciones' ? 'Software para gestionar clases de barre' : 'mes con cinco semanas');
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain(`<loc>https://www.tentare.app${path}</loc>`);
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Sitemap: https://www.tentare.app/sitemap.xml');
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
  });
}
