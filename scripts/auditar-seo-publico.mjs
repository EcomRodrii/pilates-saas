// Ejecutar tras publicar: node scripts/auditar-seo-publico.mjs
// Solo destinos públicos del sitemap de www. Sin iniciar sesión ni seguimiento de redirecciones.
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
    await page.route('**/*', route => {
      const req = route.request();
      return req.isNavigationRequest() && req.frame() === page.mainFrame() && !req.redirectedFrom()
        && new URL(req.url()).origin === origin ? route.continue() : route.abort();
    });
    while (pending.length) {
      const url = pending.shift();
      try {
        const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (res?.status() !== 200) throw Error('HTTP ' + res?.status());
        const report = await page.evaluate(() => ({
          title: document.title.trim(),
          h1: Array.from(document.querySelectorAll('h1'), h => h.textContent.trim()),
          canonical: Array.from(document.querySelectorAll('link[rel=canonical]'), l => l.href),
          robots: Array.from(document.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i]'), m => m.content).join(' '),
          description: document.querySelector('meta[name=description]')?.content.trim(),
          schemaOK: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).every(s => {
            try { JSON.parse(s.textContent); return true; } catch { return false; }
          }),
        }));
        const errors = [];
        if (!report.title || !report.description) errors.push('título o descripción ausente');
        if (titles.has(report.title)) errors.push('título repetido con ' + titles.get(report.title));
        titles.set(report.title, url);
        if (report.h1.length !== 1 || !report.h1[0]) errors.push('H1');
        if (report.canonical.length !== 1 || report.canonical[0] !== new URL(url).href) errors.push('canonical');
        if (/\b(noindex|none)\b/i.test(report.robots + ' ' + (res.headers()['x-robots-tag'] || ''))) errors.push('noindex');
        if (!report.schemaOK) errors.push('JSON-LD inválido');
        if (errors.length) failures.push({ url, errors });
      } catch (e) { failures.push({ url, error: String(e) }); }
    }
  }
  await Promise.all([worker(), worker()]);
  console.log(JSON.stringify({ total: urls.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
