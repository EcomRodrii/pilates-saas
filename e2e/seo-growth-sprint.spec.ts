import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { urlDe } from '../lib/seo/paginas';
import { GRATIS_RESERVAS_MES } from '../lib/landing/founding-gratis';

const guia = '/recursos/mejor-software-para-estudios-de-pilates';
const gratis = '/recursos/software-pilates-gratis';
const evidencia = 'test-results/seo-evidencia';
for (const path of [guia, gratis]) {
  test(`${path}: herramienta en HTML inicial, canonical y sitemap`, async ({ request }) => {
    const r = await request.get(path);
    expect(r.status()).toBe(200);
    const html = await r.text();
    expect(html).toContain(`rel="canonical" href="${urlDe(path)}"`);
    expect(html.replace(/<script[\s\S]*?<\/script>/g, '')).toContain(path === guia ? 'Descargar mi guión de prueba' : 'Reservas de clases de los últimos 30 días');
    expect(html).not.toMatch(/<meta[^>]*name="robots"[^>]*content="[^"]*noindex/);
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain(`<loc>${urlDe(path)}</loc>`);
    mkdirSync(evidencia, { recursive: true });
    writeFileSync(`${evidencia}/growth-${path.split('/').pop()}.json`, JSON.stringify({ path, status: r.status(), canonical: urlDe(path), initialHtml: true, sitemap: true }, null, 2));
  });
}

for (const width of [390, 1440]) {
  test(`preparar y descargar una prueba a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${guia}#guion-de-prueba`);
    const tool = page.getByRole('group', { name: 'Preparar una prueba de software' });
    await tool.getByRole('combobox', { name: 'Disciplina', exact: true }).selectOption('barre');
    await tool.getByRole('combobox', { name: 'Modelo de venta', exact: true }).selectOption('bono');
    await expect(tool.getByRole('heading', { name: 'Reserva, cancelación y saldo del bono' })).toBeVisible();
    await expect(tool.getByRole('heading', { name: 'Cinco martes y una clase fija' })).toHaveCount(0);
    await tool.getByRole('combobox', { name: 'Resultado: Una oferta de lista de espera', exact: true }).selectOption('Pendiente de confirmar');
    const downloadPromise = page.waitForEvent('download');
    await tool.getByRole('link', { name: 'Descargar mi guión de prueba', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('guion-prueba-software.md');
    const file = (await download.path())!;
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('Disciplina: barre. Modelo: bono. Clase fija: no.');
    expect(text).toContain('Resultado: Pendiente de confirmar');
    expect(text).not.toContain('Resultado: Cumple');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    mkdirSync(evidencia, { recursive: true });
    writeFileSync(`${evidencia}/growth-prueba-${width}.png`, await tool.screenshot());
    await page.goto(`${gratis}#comprobar-plan-gratis`);
    const freeTool = page.getByRole('group', { name: 'Comprobar el límite gratuito de Tentare' });
    const input = freeTool.getByLabel('Reservas de clases de los últimos 30 días', { exact: true });
    await input.fill(String(GRATIS_RESERVAS_MES));
    await expect(freeTool.getByRole('status')).toHaveText(new RegExp(`^Con ${GRATIS_RESERVAS_MES} reservas no superarías el umbral`));
    await input.fill(String(GRATIS_RESERVAS_MES + 1));
    await expect(freeTool.getByRole('status')).toHaveText(new RegExp(`^Con ${GRATIS_RESERVAS_MES + 1} reservas superarías el umbral`));
    await input.fill('-1');
    await expect(freeTool.getByRole('status')).toContainText('igual o mayor que cero');
    await input.fill(String(GRATIS_RESERVAS_MES + 1));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    writeFileSync(`${evidencia}/growth-gratis-${width}.png`, await freeTool.screenshot());
  });
}
