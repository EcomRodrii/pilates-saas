import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { urlDe } from '../lib/seo/paginas';

// Los adjuntos de un test que pasa no se conservan: se escriben en una carpeta fija que sube el workflow.
const EVIDENCIA = 'test-results/seo-evidencia';
function guardar(nombre: string, cuerpo: Buffer | string) {
  mkdirSync(EVIDENCIA, { recursive: true });
  writeFileSync(`${EVIDENCIA}/${nombre}`, cuerpo);
}

// Solo el build local de CI con datos ficticios. No consultar producción.
const pages = [
  // «Cada reformer, una plaza» era un título de la portada anterior; desde dic-2026 lo cuenta el primer momento del día.
  { path: '/', answer: 'Si numeras los puestos de la sala, cada cliente escoge el suyo.' },
  { path: '/funcionalidades', answer: 'Tu web, tus datos y tus herramientas conectadas.' },
  { path: '/funcionalidades/bonos-y-membresias', answer: 'no es un cuarto plan de cobro' },
  { path: '/funcionalidades/plazas-fijas', answer: 'En automático, se revisan las reglas' },
  { path: '/sobre-tentare', answer: '¿Cómo gestiona Tentare las plazas fijas y las recuperaciones de Pilates?' },
  { path: '/soluciones', answer: 'Software para gestionar clases de barre' },
  { path: '/soluciones/estudio-de-pilates-reformer', answer: 'mes con cinco semanas' },
  { path: '/funcionalidades/control-horario', answer: 'Primero dices cómo trabaja cada instructor' },
  { path: '/funcionalidades/tpv-y-caja', answer: 'Cinco formas de cobrar, y no todas significan lo mismo' },
  { path: '/funcionalidades/citas', answer: 'Las clases de grupo se llenan solas. Las citas, no' },
  { path: '/funcionalidades/cierre-de-ano', answer: 'El resumen que te pide tu gestoría, sin montar un Excel.' },
  { path: '/funcionalidades/clase-de-prueba', answer: 'Las reglas, una a una' },
];
for (const { path, answer } of pages) {
  test(`${path}: canonical, indexabilidad, sitemap y respuesta sin JavaScript`, async ({ request }) => {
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
    guardar(`seo-${path === '/' ? 'home' : path.split('/').pop()}.json`, JSON.stringify({ path, status: response.status(), canonical: canonical.map(m => m[1]), initialHtmlContainsAnswer: true, sitemapContainsUrl: true, robotsStatus: robots.status() }, null, 2));
  });
}

for (const width of [390, 1440]) {
  test(`contenido comercial y enlaces de ayuda a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/soluciones#barre');
    const barre = page.locator('#barre');
    await expect(barre).toContainText('hace falta una cuota');
    await expect(barre.getByRole('link', { name: 'planes y límites vigentes' })).toHaveAttribute('href', '/precios');
    await barre.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    guardar(`barre-${width}.png`, await page.screenshot());
    await page.goto('/soluciones/estudio-de-pilates-reformer');
    const heading = page.getByRole('heading', { name: '¿Cómo gestionar una cuota en un mes con cinco semanas?' });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
    await expect(page.getByRole('link', { name: 'el límite mensual de clases', exact: true })).toHaveAttribute('href', '/ayuda/bonos/limite-mensual-de-clases');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    guardar(`cuotas-${width}.png`, await page.screenshot());
    await page.goto('/');
    // «Ventajas» dejó su sitio al panel por dentro (dic-2026): las cuatro pestañas están en el HTML y cada una enlaza su página.
    const producto = page.locator('#producto');
    await producto.scrollIntoViewIfNeeded();
    await expect(producto).toContainText('Antes de elegir el software de tu estudio en España');
    await expect(producto.locator('[role="tabpanel"] a[href^="/funcionalidades/"]')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    guardar(`home-${width}.png`, await producto.screenshot());
    await page.goto('/funcionalidades#herramientas');
    const tools = page.locator('#herramientas');
    await tools.scrollIntoViewIfNeeded();
    await expect(tools.getByRole('heading', { level: 3 })).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    guardar(`producto-${width}.png`, await tools.screenshot());
  });
}

// Las cinco páginas de la tanda 1, a móvil y escritorio: sin desbordamiento, con sus enlaces internos vivos y, para TPV,
// sin los modelos de lector ni el PIN (no hay prueba con hardware físico).
const NUEVAS = ['control-horario', 'tpv-y-caja', 'citas', 'cierre-de-ano', 'clase-de-prueba'];
for (const width of [390, 1440]) {
  for (const slug of NUEVAS) {
    test(`/funcionalidades/${slug} a ${width}px: sin desbordamiento y con enlaces internos vivos`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/funcionalidades/${slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      // Ninguna tabla puede esconder columnas tras un scroll horizontal (en móvil se apilan).
      const tablasCortadas = await page.locator('main .feat-tabla > div').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
      expect(tablasCortadas, 'tablas con columnas fuera de pantalla').toBe(width < 640 ? 0 : tablasCortadas);
      const hrefs = await page.locator('main a[href^="/"]').evaluateAll((els) => [...new Set(els.map((e) => (e.getAttribute('href') ?? '').split('#')[0]))]);
      const rotos: string[] = [];
      for (const h of hrefs.filter(Boolean)) {
        const r = await request.get(h);
        if (r.status() !== 200) rotos.push(`${h} → ${r.status()}`);
      }
      expect(rotos, rotos.join(', ')).toEqual([]);
      if (slug === 'tpv-y-caja') {
        const texto = await page.locator('main').innerText();
        expect(texto).not.toMatch(/S700|WisePOS|BBPOS|\bPIN\b/);
      }
      guardar(`pagina-${slug}-${width}.png`, await page.screenshot({ fullPage: true }));
    });
  }
}
