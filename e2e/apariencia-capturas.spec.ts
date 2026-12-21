import { test, expect, type Locator } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';

// Capturas de la app completa con el tema PUBLICADO que pinta el servidor (el `<style>` del layout, como en
// producción): Crema de serie y Carbón (slug `tentare-carbon`, lib/studio-seo.ts). En Carbón además se mide el
// contraste de textos, iconos y controles activos. Solo corre con CAPTURAS=<carpeta> (job `e2e-capa-defecto`
// del CI, que las sube como artefacto). Datos inventados.

test.skip(!process.env.CAPTURAS, 'Solo para generar capturas (CAPTURAS=<carpeta>)');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 180_000 });

// `heredado` = un estudio con Carbón + Editorial elegidos que publicó ANTES del corte: su app se ve como hoy (ANTES);
// `carbon` = el mismo tema ya publicado desde el corte (DESPUÉS).
const TEMAS = [
  { id: 'crema', slug: SLUG, estilo: 'crema', archivo: 'crema' },
  { id: 'heredado', slug: 'tentare-heredado', estilo: 'carbon', archivo: 'antes-heredado' },
  { id: 'carbon', slug: 'tentare-carbon', estilo: 'carbon', archivo: 'despues-carbon' },
] as const;
const PANTALLAS = [['inicio', ''], ['reserva', '/reservar'], ['mi-cuenta', '/perfil']] as const;

/** Lo que tiene que leerse en cada pantalla y su contraste mínimo (4,5 texto; 3 iconos y días apagados). */
const LEGIBLE: Record<string, [string, number][]> = {
  inicio: [
    ['.pestanas-estudio a span', 4.5], ['.pestanas-estudio a svg', 3], ['.tarjeta-vacia p', 4.5],
    ['.tarjeta-vacia > span:not(.tarjeta-vacia__icono)', 4.5], ['.cabecera-estudio__arriba .boton-redondo svg', 3],
  ],
  reserva: [['.pestanas-estudio a span', 4.5], ['.day__semana', 3], ['.day__numero', 3]],
  'mi-cuenta': [['.ficha-cuenta__ver', 4.5]],
};

/** Contraste del color de cada elemento contra lo que tiene detrás, componiendo fondos y opacidades en un lienzo. */
const contrastes = (l: Locator) => l.evaluateAll((els) => els.map((el) => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const pinta = (color: string, alfa = 1) => { ctx.globalAlpha = alfa; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); };
  const lee = () => {
    const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const cadena: Element[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) cadena.unshift(n);
  pinta('#ffffff');
  let opacidad = 1;
  for (const n of cadena) {
    const cs = getComputedStyle(n);
    opacidad *= Number(cs.opacity);
    pinta(cs.backgroundColor, opacidad);
  }
  const fondo = lee();
  pinta(getComputedStyle(el).color, opacidad);
  const tinta = lee();
  return (Math.max(fondo, tinta) + 0.05) / (Math.min(fondo, tinta) + 0.05);
}));

for (const tema of TEMAS) {
  for (const [nombre, ruta] of PANTALLAS) {
    test(`${tema.id} · ${nombre}`, async ({ page }) => {
      await sembrarSociaCompleta(page, { relojMadrid: true });
      await page.goto(`/portal/${tema.slug}${ruta}`);
      const app = page.locator(".student-app[data-capa='nueva']").first();
      await expect(app).toBeVisible({ timeout: 90_000 });
      await expect(app).toHaveAttribute('data-estilo', tema.estilo);
      await expect(page.locator('main')).toBeVisible({ timeout: 60_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.clock.runFor(3000);
      await page.screenshot({ path: `${process.env.CAPTURAS}/${tema.archivo}-${nombre}.png`, fullPage: true });

      if (tema.id !== 'carbon') return;
      const flojos: string[] = [];
      for (const [selector, minimo] of LEGIBLE[nombre]) {
        const vistos = await contrastes(app.locator(selector));
        if (!vistos.length) flojos.push(`${selector}: no está en la pantalla`);
        else if (Math.min(...vistos) < minimo) flojos.push(`${selector}: ${Math.min(...vistos).toFixed(2)} < ${minimo}`);
      }
      expect(flojos).toEqual([]);
    });
  }
}
