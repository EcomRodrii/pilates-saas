import type { Page } from '@playwright/test';

// Lo que la página tarda y se mueve, medido en el propio navegador: elemento más grande (LCP), saltos (CLS) y la
// interacción más lenta (lo que mira INP).
type Medidas = { lcp: number; elemento: string; cls: number; interaccion: number };

export async function medirCarga(page: Page) {
  await page.addInitScript(() => {
    const m = { lcp: 0, elemento: '', cls: 0, interaccion: 0 };
    (window as unknown as { __medidas: typeof m }).__medidas = m;
    const mirar = (tipo: string, ver: (e: PerformanceEntry) => void, extra: object = {}) =>
      new PerformanceObserver((l) => l.getEntries().forEach(ver)).observe({ type: tipo, buffered: true, ...extra });
    mirar('largest-contentful-paint', (e) => {
      const el = (e as PerformanceEntry & { element?: Element }).element;
      m.lcp = Math.round(e.startTime);
      m.elemento = el ? `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}` : '';
    });
    mirar('layout-shift', (e) => {
      const s = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!s.hadRecentInput) m.cls += s.value;
    });
    mirar('event', (e) => { m.interaccion = Math.max(m.interaccion, Math.round(e.duration)); }, { durationThreshold: 16 });
  });
}

export const leerMedidas = (page: Page): Promise<Medidas> => page.evaluate(() => {
  const m = (window as unknown as { __medidas: Medidas }).__medidas;
  return { ...m, cls: Math.round(m.cls * 1000) / 1000 };
});
