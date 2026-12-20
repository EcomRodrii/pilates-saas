import { test, expect } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';
import { temaAppCssText } from '../lib/student/apariencia';

// Capturas de la app completa con el color, el estilo y la letra del editor. Solo corre con CAPTURAS=<carpeta>
// (job `e2e-capa-defecto` del CI, que las sube como artefacto). Datos inventados.

test.skip(!process.env.CAPTURAS, 'Solo para generar capturas (CAPTURAS=<carpeta>)');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 180_000 });

const TEMAS = [
  { id: 'crema-editorial', color: '#A85C72', estilo: 'crema', tipografia: 'editorial' },
  { id: 'carbon-editorial', color: '#A85C72', estilo: 'carbon', tipografia: 'editorial' },
] as const;

const PANTALLAS = [['inicio', ''], ['reserva', '/reservar'], ['mi-cuenta', '/perfil']] as const;

for (const tema of TEMAS) {
  for (const [nombre, ruta] of PANTALLAS) {
    test(`${tema.id} · ${nombre}`, async ({ page }) => {
      await sembrarSociaCompleta(page, { relojMadrid: true });
      await page.goto(`/portal/${SLUG}${ruta}`);
      const app = page.locator(".student-app[data-capa='nueva']").first();
      await expect(app).toBeVisible({ timeout: 90_000 });
      await expect(page.locator('main')).toBeVisible({ timeout: 60_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.clock.runFor(1500);

      // El servidor del e2e publica el tema de serie: se aplica encima igual que el layout, con un <style> dentro de la app.
      const css = temaAppCssText(tema.color, {
        estilo: tema.estilo, tipografia: tema.tipografia, marca: 'fiel', boton: 'marca', encuadre: 'arriba',
      });
      await app.evaluate((el, t) => {
        const s = document.createElement('style');
        s.textContent = t.css;
        el.prepend(s);
        el.setAttribute('data-estilo', t.estilo);
        el.setAttribute('data-tipografia', t.tipografia);
      }, { css, estilo: tema.estilo, tipografia: tema.tipografia });

      const visto = await app.evaluate(async (el) => {
        await document.fonts.ready;
        const cs = getComputedStyle(el);
        return { primario: cs.getPropertyValue('--primary').trim().toLowerCase(), letra: cs.fontFamily };
      });
      expect(visto.primario).not.toBe('#594bd6');
      expect(visto.letra).toMatch(/Figtree/i);

      await page.clock.runFor(1500);
      await page.screenshot({ path: `${process.env.CAPTURAS}/${tema.id}-${nombre}.png`, fullPage: true });
    });
  }
}
