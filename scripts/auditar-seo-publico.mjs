// Ejecutar tras publicar: node scripts/auditar-seo-publico.mjs
// Solo destinos públicos del sitemap de www. Sin iniciar sesión ni seguimiento de redirecciones.
import { setTimeout as pausa } from 'node:timers/promises';
import { chromium } from '@playwright/test';

const origin = 'https://www.tentare.app';
const browser = await chromium.launch();
const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
const failures = [];
try {
  const response = await context.request.get(origin + '/sitemap.xml', { maxRedirects: 0 });
  if (response.status() !== 200) throw Error('Sitemap HTTP ' + response.status());
  const parser = await context.newPage();
  const urls = await parser.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('Sitemap XML inválido');
    return Array.from(doc.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'loc'), n => n.textContent.trim());
  }, await response.text());
  await parser.close();
  if (!urls.length || new Set(urls).size !== urls.length) throw Error('Sitemap vacío o con duplicados');
  for (const url of urls) {
    const u = new URL(url);
    if (u.origin !== origin || u.username || u.password || u.search || u.hash) throw Error('URL fuera de ámbito');
  }
  const pending = urls.slice();
  const titles = new Map();
  async function worker() {
    const page = await context.newPage();
    // Cargar solo el documento. Evita redirecciones automáticas y peticiones de terceros.
    await page.route('**/*', route => route.abort());
    while (pending.length) {
      await pausa(1500);
      const url = pending.shift();
      try {
        const res = await context.request.get(url, { maxRedirects: 0, timeout: 30000 });
        if (res.status() === 429 || res.status() === 503) {
          failures.push({ url, status: res.status(), retryAfter: res.headers()['retry-after'] ?? null });
          await res.dispose();
          break;
        }
        if (res.status() !== 200) {
          failures.push({ url, status: res.status(), location: res.headers().location ?? null });
          await res.dispose();
          continue;
        }
        const robotsHeader = res.headers()['x-robots-tag'] || '';
        const html = await res.text();
        await res.dispose();
        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        const report = await page.evaluate((documentUrl) => ({
          title: document.title.trim(),
          h1: Array.from(document.querySelectorAll('h1'), h => h.textContent.trim()),
          canonical: Array.from(document.querySelectorAll('link[rel=canonical]'), l => new URL(l.getAttribute('href'), documentUrl).href),
          robots: Array.from(document.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i]'), m => m.content).join(' '),
          description: document.querySelector('meta[name=description]')?.content.trim(),
          schemaOK: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).every(s => {
            try { JSON.parse(s.textContent); return true; } catch { return false; }
          }),
        }), url);
        const errors = [];
        if (!report.title || !report.description) errors.push('título o descripción ausente');
        if (titles.has(report.title)) errors.push('título repetido con ' + titles.get(report.title));
        titles.set(report.title, url);
        if (report.h1.length !== 1 || !report.h1[0]) errors.push('H1');
        if (report.canonical.length !== 1 || report.canonical[0] !== new URL(url).href) errors.push('canonical');
        if (/\b(noindex|none)\b/i.test(report.robots + ' ' + robotsHeader)) errors.push('noindex');
        if (!report.schemaOK) errors.push('JSON-LD inválido');
        if (errors.length) failures.push({ url, errors });
      } catch (e) { failures.push({ url, error: String(e) }); }
    }
  }
  await worker();
  console.log(JSON.stringify({ total: urls.length, revisadas: urls.length - pending.length, pendientes: pending, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
